begin;
-- SYD Técnica. Miguel, 2-dic-2026: a Carmen Cantillo no le debe llegar ningún correo
-- ni WhatsApp de ninguna app ni automatización (recordatorios de informes, Icon Park,
-- etc.). Conserva su acceso; solo se le quitan los correos de aviso. Por id exacto.
update profiles set email_notificaciones = null where id = '06ed7a61-529d-490c-9fc7-bb20ff86c813';
delete from contactos_notificacion where profile_id = '06ed7a61-529d-490c-9fc7-bb20ff86c813';
update destinatarios set emails = coalesce((select jsonb_agg(e) from jsonb_array_elements_text(emails) e where lower(e) <> 'inmobiliaria@inmoestrategica.com' and lower(e) not like 'carmentcantillo%'), '[]'::jsonb)
where project = 'Icon Park';
commit;
