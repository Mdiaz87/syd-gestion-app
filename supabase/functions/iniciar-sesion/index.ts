import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { passwordV1, passwordV2, pinValido, problemaPinNuevo, corsHeaders, json } from "../_shared/pin.ts";

// Login por PIN hecho en el servidor. Desplegar con --no-verify-jwt (se usa
// antes de tener sesión).
// - Bloqueo real: 5 fallos por persona o 20 por IP en 15 min (antes lo
//   aplicaba la pantalla y se podía saltar llamando directo a Supabase).
// - La contraseña se verifica contra el hash (verificar_password) y la
//   sesión se entrega como token de un solo uso (magic link sin correo) que
//   el navegador canjea con verifyOtp.
// - Migración: si la contraseña está aún en el formato viejo (v1), se
//   cambia a v2 en ese mismo login.
// - PIN de 6 dígitos (23-dic): quien entra con el de 4, o con un PIN que le
//   puso otro (pin_cambio_pendiente), debe mandar nuevoPin (6 dígitos) para
//   recibir la sesión; sin él se responde debeCambiarPin y no hay sesión.
const MAX_FALLOS_PERSONA = 5;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { profileId, pin, nuevoPin } = await req.json();
    if (typeof profileId !== "string" || !/^[0-9a-f-]{36}$/i.test(profileId) || !pinValido(pin)) return json({ ok: false, error: "Datos inválidos" }, 400);

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || null;

    // Auditoría 17-dic: el intento se reserva ANTES de revisar el PIN, con
    // candado en la base (peticiones en paralelo ya no se saltan el límite).
    const { data: reserva, error: eRes } = await db.rpc("login_reservar_intento", { p_profile: profileId, p_ip: ip });
    if (eRes || !reserva) return json({ ok: false, error: "No se pudo verificar" }, 500);
    if (reserva.segundos > 0) return json({ ok: false, bloqueado: true, segundosRestantes: reserva.segundos });

    const { data: perfil } = await db.from("profiles").select("id, email, legacy_id, activo").eq("id", profileId).maybeSingle();
    const key = perfil ? (perfil.legacy_id || perfil.id) : "";
    let valido = false;
    if (perfil?.activo && perfil.email) {
      const v2 = await passwordV2(key, pin);
      const { data: okV2 } = await db.rpc("verificar_password", { p_user_id: perfil.id, p_password: v2 });
      valido = !!okV2;
      if (!valido) {
        // Contraseña guardada aparte (la de Auth se cambió por una aleatoria
        // para que no se pueda adivinar directo): se acepta v2 o el formato viejo.
        const [{ data: legV2 }, { data: legV1 }, { data: okV1 }] = await Promise.all([
          db.rpc("verificar_password_legado", { p_user_id: perfil.id, p_password: v2 }),
          db.rpc("verificar_password_legado", { p_user_id: perfil.id, p_password: passwordV1(key, pin) }),
          db.rpc("verificar_password", { p_user_id: perfil.id, p_password: passwordV1(key, pin) }),
        ]);
        if (legV2 || legV1 || okV1) {
          const { error } = await db.auth.admin.updateUserById(perfil.id, { password: v2 });
          if (error) console.error("No se pudo dejar la contraseña nueva:", error.message);
          else await db.rpc("borrar_password_legado", { p_user_id: perfil.id });
          valido = true;
        }
      }
    }

    if (!valido) {
      const restantes = Math.max(0, MAX_FALLOS_PERSONA - (reserva.fallos || 0) - 1);
      return json({ ok: false, intentosRestantes: restantes });
    }

    await db.from("login_intentos").delete().eq("profile_id", profileId);

    const { data: pendiente } = await db.from("pin_cambio_pendiente").select("profile_id").eq("profile_id", profileId).maybeSingle();
    if (pin.length !== 6 || pendiente) {
      if (nuevoPin === undefined || nuevoPin === null || nuevoPin === "") return json({ ok: false, debeCambiarPin: true, motivo: pin.length !== 6 ? "corto" : "puesto" });
      const problema = problemaPinNuevo(nuevoPin) || (nuevoPin === pin ? "El código nuevo debe ser distinto del anterior." : "");
      if (problema) return json({ ok: false, pinNuevoInvalido: problema });
      const { error: eCambio } = await db.auth.admin.updateUserById(perfil!.id, { password: await passwordV2(key, nuevoPin) });
      if (eCambio) return json({ ok: false, error: "No se pudo guardar el código nuevo" }, 500);
      await db.rpc("borrar_password_legado", { p_user_id: perfil!.id });
      await db.from("pin_cambio_pendiente").delete().eq("profile_id", profileId);
    }

    const { data: link, error: linkError } = await db.auth.admin.generateLink({ type: "magiclink", email: perfil!.email });
    if (linkError || !link?.properties?.hashed_token) return json({ ok: false, error: "No se pudo crear la sesión" }, 500);
    return json({ ok: true, tokenHash: link.properties.hashed_token });
  } catch (e) {
    return json({ ok: false, error: String(e) }, 500);
  }
});
