// Contraseña de Supabase Auth a partir del PIN (6 dígitos; los de 4 dígitos
// solo sirven para entrar una vez y crear el de 6).
// v2: HMAC con PIN_PEPPER (secreto del servidor) — sin él no se puede armar
// la contraseña aunque se conozca el PIN y la clave del usuario, así que no
// sirve probar PINs directo contra Supabase Auth.
// v1 (viejo, derivable desde el navegador): solo para migrar al entrar.
const enc = new TextEncoder();

export async function passwordV2(key: string, pin: string): Promise<string> {
  const llave = await crypto.subtle.importKey("raw", enc.encode(Deno.env.get("PIN_PEPPER")!), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const firma = new Uint8Array(await crypto.subtle.sign("HMAC", llave, enc.encode(`${key}:${pin}`)));
  return "v2-" + Array.from(firma, b => b.toString(16).padStart(2, "0")).join("");
}

export const passwordV1 = (key: string, pin: string) => `syd-${key}-${pin}`;

// Para entrar: el PIN de 6 o, mientras se migra, el viejo de 4.
export const pinValido = (pin: unknown): pin is string => typeof pin === "string" && /^(\d{4}|\d{6})$/.test(pin);

// PIN nuevo: 6 dígitos y que no sea fácil de adivinar. Devuelve el motivo o "".
const FACILES = ["123456", "234567", "345678", "456789", "012345", "654321", "543210", "987654", "876543", "765432", "121212", "112233", "123123"];
export function problemaPinNuevo(pin: unknown): string {
  if (typeof pin !== "string" || !/^\d{6}$/.test(pin)) return "El código debe tener 6 números.";
  if (/^(\d)\1{5}$/.test(pin) || FACILES.includes(pin)) return "Ese código es muy fácil de adivinar. Elige otro.";
  return "";
}

// PIN puesto por el servidor (persona nueva o reseteo): 6 dígitos, no fácil.
export function genPin(): string {
  for (;;) {
    const pin = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    if (!problemaPinNuevo(pin)) return pin;
  }
}

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
