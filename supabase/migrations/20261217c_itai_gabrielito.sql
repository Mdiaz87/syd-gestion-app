-- Miguel confirmó (17-dic): el socio "Gabriel" del D5H normal es Gabrielito.
update itai_sociedades set socio_nombre = 'Gabrielito'
where equipo_id = 'd5hnormal' and socio_nombre = 'Gabriel';
