-- Miguel, 2-dic-2026: también sin avisos ccgerencia@cycexitocorporativo.com (Natalia Naranjo) y carvajalinoluism@gmail.com.
begin;
update profiles set email_notificaciones = null where id = '994e2c22-3f6f-412c-9a96-4ab112057a1e';
update destinatarios set emails = coalesce((select jsonb_agg(e) from jsonb_array_elements_text(emails) e
  where lower(e) not in ('ccgerencia@cycexitocorporativo.com', 'carvajalinoluism@gmail.com')), '[]'::jsonb)
where project = 'Icon Park';
commit;
