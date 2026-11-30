-- Catálogo de EJEMPLO para arrancar el cotizador de Obras externas
-- (2026-11-30). Precios aproximados de Barranquilla, marcados ejemplo = true:
-- se reemplazan con la lista de precios que va a mandar Iván. Solo se carga
-- si el catálogo está vacío.
do $$
declare
  v_cemento uuid; v_arena uuid; v_bloque4 uuid; v_bloque5 uuid; v_estuco uuid; v_vinilo uuid;
  v_oficial uuid; v_ayudante uuid; v_herram uuid;
  v_act uuid;
begin
  if exists (select 1 from oe_catalogo) then return; end if;

  insert into oe_insumos (tipo, nombre, unidad, precio, ejemplo) values ('material','Cemento gris 50 kg','bulto',34000,true) returning id into v_cemento;
  insert into oe_insumos (tipo, nombre, unidad, precio, ejemplo) values ('material','Arena de revoque','m³',75000,true) returning id into v_arena;
  insert into oe_insumos (tipo, nombre, unidad, precio, ejemplo) values ('material','Bloque #4 (10x20x40)','und',2300,true) returning id into v_bloque4;
  insert into oe_insumos (tipo, nombre, unidad, precio, ejemplo) values ('material','Bloque #5 (12x20x40)','und',2700,true) returning id into v_bloque5;
  insert into oe_insumos (tipo, nombre, unidad, precio, ejemplo) values ('material','Estuco plástico 25 kg','cuñete',62000,true) returning id into v_estuco;
  insert into oe_insumos (tipo, nombre, unidad, precio, ejemplo) values ('material','Pintura vinilo tipo 1','galón',75000,true) returning id into v_vinilo;
  insert into oe_insumos (tipo, nombre, unidad, precio, ejemplo) values ('mano_obra','Oficial (jornal con prestaciones)','día',120000,true) returning id into v_oficial;
  insert into oe_insumos (tipo, nombre, unidad, precio, ejemplo) values ('mano_obra','Ayudante (jornal con prestaciones)','día',85000,true) returning id into v_ayudante;
  insert into oe_insumos (tipo, nombre, unidad, precio, ejemplo) values ('equipo','Herramienta menor','gl',1000,true) returning id into v_herram;
  insert into oe_insumos (tipo, nombre, unidad, precio, ejemplo) values
    ('material','Triturado','m³',110000,true),
    ('material','Acero de refuerzo 60.000 psi','kg',4800,true),
    ('material','Cerámica de piso (promedio)','m²',38000,true),
    ('material','Pegante cerámico 25 kg','bulto',22000,true),
    ('material','Pintura vinilo tipo 2','galón',50000,true),
    ('transporte','Volqueta (viaje 6 m³)','viaje',280000,true);

  -- Actividades con análisis por insumos (se recalculan solas al cambiar un precio)
  insert into oe_catalogo (capitulo, codigo, descripcion, unidad, rendimiento, palabras, ejemplo)
    values ('Pañetes','PA-01','Pañete liso en muros interiores, mortero 1:4, e = 1,5 cm','m²','12 m²/día, oficial + ayudante','pañete revoque repello frisado muro pared interior',true) returning id into v_act;
  insert into oe_catalogo_apu (catalogo_id, insumo_id, cantidad, desperdicio_pct) values
    (v_act, v_cemento, 0.155, 5), (v_act, v_arena, 0.02, 10), (v_act, v_oficial, 1.0/12, 0), (v_act, v_ayudante, 1.0/12, 0), (v_act, v_herram, 1, 0);

  insert into oe_catalogo (capitulo, codigo, descripcion, unidad, rendimiento, palabras, ejemplo)
    values ('Mampostería','MA-01','Muro en bloque #4 pegado con mortero 1:4','m²','10 m²/día, oficial + ayudante','muro levante bloque mamposteria pared divisoria',true) returning id into v_act;
  insert into oe_catalogo_apu (catalogo_id, insumo_id, cantidad, desperdicio_pct) values
    (v_act, v_bloque4, 12.5, 5), (v_act, v_cemento, 0.09, 5), (v_act, v_arena, 0.012, 10), (v_act, v_oficial, 0.1, 0), (v_act, v_ayudante, 0.1, 0), (v_act, v_herram, 1, 0);

  insert into oe_catalogo (capitulo, codigo, descripcion, unidad, rendimiento, palabras, ejemplo)
    values ('Mampostería','MA-02','Muro en bloque #5 pegado con mortero 1:4','m²','9 m²/día, oficial + ayudante','muro levante bloque mamposteria pared fachada',true) returning id into v_act;
  insert into oe_catalogo_apu (catalogo_id, insumo_id, cantidad, desperdicio_pct) values
    (v_act, v_bloque5, 12.5, 5), (v_act, v_cemento, 0.11, 5), (v_act, v_arena, 0.014, 10), (v_act, v_oficial, 1.0/9, 0), (v_act, v_ayudante, 1.0/9, 0), (v_act, v_herram, 1, 0);

  insert into oe_catalogo (capitulo, codigo, descripcion, unidad, rendimiento, palabras, ejemplo)
    values ('Estucos y pinturas','EP-01','Estuco plástico sobre pañete, dos manos','m²','30 m²/día, oficial + ayudante','estuco estucado masilla muro pared',true) returning id into v_act;
  insert into oe_catalogo_apu (catalogo_id, insumo_id, cantidad, desperdicio_pct) values
    (v_act, v_estuco, 0.06, 5), (v_act, v_oficial, 1.0/30, 0), (v_act, v_ayudante, 1.0/30, 0);

  insert into oe_catalogo (capitulo, codigo, descripcion, unidad, rendimiento, palabras, ejemplo)
    values ('Estucos y pinturas','EP-02','Pintura vinilo tipo 1, tres manos, muros interiores','m²','35 m²/día, oficial','pintura vinilo pintar muro pared interior',true) returning id into v_act;
  insert into oe_catalogo_apu (catalogo_id, insumo_id, cantidad, desperdicio_pct) values
    (v_act, v_vinilo, 0.07, 5), (v_act, v_oficial, 1.0/35, 0);

  -- Actividades con costo directo (sin análisis)
  insert into oe_catalogo (capitulo, codigo, descripcion, unidad, costo_mo, costo_material, palabras, ejemplo) values
    ('Preliminares','PR-01','Localización y replanteo','m²',3500,800,'replanteo localizacion trazado',true),
    ('Preliminares','PR-02','Demolición de muros en mampostería','m²',14000,0,'demoler demolicion tumbar muro',true),
    ('Preliminares','PR-03','Demolición de enchape o piso existente','m²',12000,0,'demoler levantar enchape piso baldosa ceramica',true),
    ('Preliminares','PR-04','Retiro de escombros (cargue y botada)','m³',25000,48000,'escombros retiro botada volqueta',true),
    ('Pañetes','PA-02','Pañete exterior impermeabilizado, e = 2 cm','m²',19000,12000,'pañete revoque exterior fachada impermeabilizado',true),
    ('Pañetes','PA-03','Pañete bajo placa (cielo)','m²',22000,9500,'pañete cielo techo bajo placa',true),
    ('Pañetes','PA-04','Filos y dilataciones','ml',5000,1000,'filos dilatacion esquinas',true),
    ('Estucos y pinturas','EP-03','Pintura exterior tipo Koraza, dos manos','m²',8000,9000,'pintura exterior fachada koraza',true),
    ('Estucos y pinturas','EP-04','Estuco y pintura de cielo raso','m²',15000,10000,'pintura cielo techo estuco',true),
    ('Pisos y enchapes','PE-01','Alistado de piso en mortero, e = 4 cm','m²',14000,12000,'alistado nivelacion piso mortero',true),
    ('Pisos y enchapes','PE-02','Suministro e instalación de cerámica de piso','m²',22000,52000,'piso ceramica baldosa enchape instalar',true),
    ('Pisos y enchapes','PE-03','Enchape de muro en baño o cocina','m²',26000,50000,'enchape muro baño cocina pared ceramica',true),
    ('Pisos y enchapes','PE-04','Guardaescoba en cerámica','ml',6000,7000,'guardaescoba zocalo',true),
    ('Concretos','CO-01','Placa de contrapiso en concreto 3.000 psi, e = 10 cm','m²',18000,45000,'placa contrapiso concreto piso',true),
    ('Concretos','CO-02','Columna en concreto 3.000 psi (sin acero)','m³',180000,520000,'columna concreto estructura',true),
    ('Concretos','CO-03','Acero de refuerzo figurado e instalado','kg',1400,5200,'acero hierro refuerzo varilla',true),
    ('Cielos y drywall','CD-01','Cielo raso en drywall con estructura','m²',18000,32000,'cielo raso drywall techo superboard',true),
    ('Cielos y drywall','CD-02','Muro en drywall, doble cara','m²',22000,45000,'muro drywall divisoria tabique',true),
    ('Instalaciones','IN-01','Punto hidráulico (agua fría)','und',45000,40000,'punto hidraulico agua tuberia',true),
    ('Instalaciones','IN-02','Punto sanitario','und',55000,50000,'punto sanitario desague',true),
    ('Instalaciones','IN-03','Salida eléctrica (toma o interruptor)','und',40000,45000,'punto electrico toma interruptor salida',true),
    ('Instalaciones','IN-04','Instalación de aparato sanitario','und',70000,0,'sanitario inodoro lavamanos instalar',true),
    ('Cubiertas','CU-01','Impermeabilización con manto asfáltico','m²',12000,28000,'impermeabilizacion manto cubierta techo',true),
    ('Carpintería','CA-01','Instalación de puerta en madera (sin suministro)','und',80000,0,'puerta instalar carpinteria',true),
    ('Aseo','AS-01','Aseo general y entrega','m²',2500,500,'aseo limpieza entrega',true);
end $$;
