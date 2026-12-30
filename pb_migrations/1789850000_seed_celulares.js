/// <reference path="../pb_data/types.d.ts" />
// Carga inicial del Stock de Celulares: equipos y lineas ya en uso al
// momento de lanzar el modulo, mas un movimiento de "entrega" por cada
// equipo ya asignado (para que el stock arranque reflejando la realidad,
// no vacio). Fuente: planilla "Celulares - datos cruzados.xlsx" depurada
// y reconciliada contra fichadas_legajos -- ver
// docs/superpowers/specs/2026-12-30-stock-celulares-design.md, seccion
// "Carga inicial". Migracion puntual, no reutilizable (mismo criterio que
// 1789590000_choferes_legajos_reales.js).
//
// CEL-001..CEL-040 (equipos nuevos sin desembalar) NO se importan: se dan
// de alta a mano a medida que se entregan. VIEJO-001..VIEJO-038 son
// equipos anteriores (sin codigo propio en la planilla vieja) que siguen
// en uso sin devolver -- se les asigna un codigo provisorio para poder
// representarlos en el sistema nuevo, editable despues. 18 equipos tienen
// IMEI problematico (15 faltantes, 2 con largo invalido, 1 con digito
// verificador invalido -- se importan igual, tal cual figuraba en la
// planilla, nunca inventado). No hay pantalla de edicion de equipos
// todavia: corregirlos por ahora requiere entrar al admin de PocketBase.
// responsable_externo cubre a quienes tienen un equipo entregado pero no
// son empleados en fichadas_legajos (oficinas, sectores, familiares de
// los dueños).
migrate((db) => {
  const dao = new Dao(db);

  const DATOS_EQUIPOS = [
    { codigo: 'CEL-041', marca_modelo: 'Samsung A03 Core', imei: '351517232599991', numero_serie: '2080', condicion: 'usado', fecha_alta: '2022-04-25' },
    { codigo: 'CEL-042', marca_modelo: 'Samsung A03 Core', imei: '351517232591576', numero_serie: 'R7MRC049BTR', condicion: 'usado', fecha_alta: '2026-09-16' },
    { codigo: 'CEL-043', marca_modelo: 'ZTE Blade A54', imei: '862345067539961', numero_serie: '5111693231', condicion: 'usado', fecha_alta: '2026-06-02' },
    { codigo: 'CEL-044', marca_modelo: 'TCL 405', imei: '', numero_serie: 'T00930LEQ1', condicion: 'usado', fecha_alta: '2024-09-26' },
    { codigo: 'CEL-045', marca_modelo: 'Samsung A03 Core', imei: '351517232600179', numero_serie: 'R7MRC047S3V', condicion: 'usado', fecha_alta: '2022-05-14' },
    { codigo: 'CEL-046', marca_modelo: 'Motorola Moto E14', imei: '357142610969361', numero_serie: 'RV8J400Z0QZ', condicion: 'usado', fecha_alta: '2024-09-26' },
    { codigo: 'CEL-047', marca_modelo: 'Samsung A03 Core', imei: '351517232601771', numero_serie: 'R7MRC03RD8D', condicion: 'usado', fecha_alta: '2022-05-05' },
    { codigo: 'CEL-048', marca_modelo: 'Samsung A03 Core', imei: '351517232555845', numero_serie: 'R7MRC04CTDF', condicion: 'usado', fecha_alta: '2022-05-07' },
    { codigo: 'CEL-049', marca_modelo: 'TCL 405', imei: '357427651126512', numero_serie: '', condicion: 'usado', fecha_alta: '2025-02-05' },
    { codigo: 'CEL-050', marca_modelo: 'Samsung A23', imei: '', numero_serie: '', condicion: 'usado', fecha_alta: '2016-10-07' },
    { codigo: 'CEL-051', marca_modelo: 'Samsung A03 Core', imei: '351517232637486', numero_serie: 'R7MRC048C9X', condicion: 'usado', fecha_alta: '2022-04-28' },
    { codigo: 'CEL-052', marca_modelo: 'Samsung A03 Core', imei: '350357332851781', numero_serie: 'R7MTA00EDXW', condicion: 'usado', fecha_alta: '2023-02-03' },
    { codigo: 'CEL-053', marca_modelo: 'Samsung A03 Core', imei: '', numero_serie: '', condicion: 'usado', fecha_alta: '2024-06-12' },
    { codigo: 'CEL-054', marca_modelo: 'Motorola One Fusion', imei: '', numero_serie: '', condicion: 'usado', fecha_alta: '2019-08-26' },
    { codigo: 'CEL-055', marca_modelo: 'Motorola G7 Play', imei: '352192101246444', numero_serie: 'ZY323PTX2D', condicion: 'usado', fecha_alta: '2022-05-17' },
    { codigo: 'CEL-056', marca_modelo: 'iPhone SE', imei: '', numero_serie: '', condicion: 'usado', fecha_alta: '2019-11-19' },
    { codigo: 'CEL-057', marca_modelo: 'Samsung A03 Core', imei: '351517232614972', numero_serie: 'R7MRC03ZRVZ', condicion: 'usado', fecha_alta: '2022-05-17' },
    { codigo: 'CEL-058', marca_modelo: 'Samsung A03 Core', imei: '351517232567584', numero_serie: 'R7MRC03RKBE', condicion: 'usado', fecha_alta: '2022-04-28' },
    { codigo: 'CEL-059', marca_modelo: 'Samsung A03 Core', imei: '', numero_serie: 'R7MRC049BTR', condicion: 'usado', fecha_alta: '2023-07-12' },
    { codigo: 'CEL-060', marca_modelo: 'Samsung A03 Core', imei: '351517232623965', numero_serie: 'R7MRC03ZZ0N', condicion: 'usado', fecha_alta: '2022-11-15' },
    { codigo: 'CEL-061', marca_modelo: 'Samsung A03 Core', imei: '351517232599884', numero_serie: 'R7MRC047N3D', condicion: 'usado', fecha_alta: '2023-02-01' },
    { codigo: 'CEL-062', marca_modelo: 'Samsung A03 Core', imei: '351517232602696', numero_serie: 'R7MRC045C7L', condicion: 'usado', fecha_alta: '2023-07-12' },
    { codigo: 'CEL-063', marca_modelo: 'TCL 405', imei: '357427651120986', numero_serie: '', condicion: 'usado', fecha_alta: '2026-10-27' },
    { codigo: 'CEL-064', marca_modelo: 'ZTE Blade A54', imei: '862345067535795', numero_serie: '5111691557', condicion: 'usado', fecha_alta: '2025-08-19' },
    { codigo: 'CEL-065', marca_modelo: 'TCL 405', imei: '357427651122206', numero_serie: '7XBILBKVZDLNV4FA', condicion: 'usado', fecha_alta: '2025-01-07' },
    { codigo: 'CEL-066', marca_modelo: 'Nokia 105', imei: '', numero_serie: '', condicion: 'usado', fecha_alta: '2025-01-14' },
    { codigo: 'CEL-067', marca_modelo: 'ZTE Blade A54', imei: '', numero_serie: '', condicion: 'usado', fecha_alta: '2025-08-12' },
    { codigo: 'CEL-068', marca_modelo: 'ZTE Blade A54', imei: '862345067540357', numero_serie: '', condicion: 'usado', fecha_alta: '2026-02-09' },
    { codigo: 'CEL-069', marca_modelo: 'ZTE Blade A54', imei: '862345067540498', numero_serie: '5111693070', condicion: 'usado', fecha_alta: '2026-05-18' },
    { codigo: 'CEL-070', marca_modelo: 'ZTE Blade A54', imei: '862345067539102', numero_serie: '5111691529', condicion: 'usado', fecha_alta: '2026-08-12' },
    { codigo: 'CEL-071', marca_modelo: 'Samsung A03 Core', imei: '351517232626026', numero_serie: 'R7MRC041BWZ', condicion: 'usado', fecha_alta: '2022-04-26' },
    { codigo: 'CEL-072', marca_modelo: 'TCL 405', imei: '357427651120937', numero_serie: 'RT3390170496333', condicion: 'usado', fecha_alta: '2025-04-09' },
    { codigo: 'CEL-073', marca_modelo: 'ZTE Blade A54', imei: '', numero_serie: '5111692246', condicion: 'usado', fecha_alta: '2025-12-05' },
    { codigo: 'CEL-074', marca_modelo: 'TCL 405', imei: '', numero_serie: '', condicion: 'usado', fecha_alta: '2024-09-23' },
    { codigo: 'CEL-075', marca_modelo: 'ZTE Blade A54', imei: '862345067533816', numero_serie: '5111692676', condicion: 'usado', fecha_alta: '2026-06-01' },
    { codigo: 'CEL-076', marca_modelo: 'ZTE Blade A54', imei: '86234506753865', numero_serie: '5111695472', condicion: 'usado', fecha_alta: '2026-04-21' },
    { codigo: 'CEL-077', marca_modelo: 'ZTE Blade A54', imei: '862345067539177', numero_serie: '5111691574', condicion: 'usado', fecha_alta: '2025-05-27' },
    { codigo: 'CEL-078', marca_modelo: 'Samsung A03 Core', imei: '', numero_serie: 'R28M711AXRN', condicion: 'usado', fecha_alta: '2025-02-18' },
    { codigo: 'CEL-079', marca_modelo: 'Motorola Moto G85', imei: '355858151973577', numero_serie: '5114', condicion: 'usado', fecha_alta: '2025-06-26' },
    { codigo: 'CEL-080', marca_modelo: 'Samsung A16', imei: '', numero_serie: '', condicion: 'usado', fecha_alta: '2026-04-21' },
    { codigo: 'VIEJO-001', marca_modelo: 'Nokia 105', imei: '357705103517267', numero_serie: '', condicion: 'usado', fecha_alta: '2026-12-30' },
    { codigo: 'VIEJO-002', marca_modelo: 'LG K8', imei: '354651083321606', numero_serie: '806ANAD332160', condicion: 'usado', fecha_alta: '2022-05-20' },
    { codigo: 'VIEJO-003', marca_modelo: 'Motorola Moto C', imei: '356483081868117', numero_serie: 'ZW3226SB3Q', condicion: 'usado', fecha_alta: '2022-05-16' },
    { codigo: 'VIEJO-004', marca_modelo: 'Samsung J1 Ace', imei: '356443808339764', numero_serie: '7332', condicion: 'usado', fecha_alta: '2018-04-18' },
    { codigo: 'VIEJO-005', marca_modelo: 'Samsung J1 Ace', imei: '356438082936727', numero_serie: '4351', condicion: 'usado', fecha_alta: '2017-11-08' },
    { codigo: 'VIEJO-006', marca_modelo: 'Samsung A03 Core', imei: '', numero_serie: '7286', condicion: 'usado', fecha_alta: '2025-01-13' },
    { codigo: 'VIEJO-007', marca_modelo: 'LG K8', imei: '354651082473705', numero_serie: '802ANYW247370', condicion: 'usado', fecha_alta: '2026-12-30' },
    { codigo: 'VIEJO-008', marca_modelo: 'Samsung J1 Ace', imei: '3564438083070229', numero_serie: '7005', condicion: 'usado', fecha_alta: '2015-07-02' },
    { codigo: 'VIEJO-009', marca_modelo: 'Samsung J2 Core', imei: '356193103120252', numero_serie: '', condicion: 'usado', fecha_alta: '2020-01-31' },
    { codigo: 'VIEJO-010', marca_modelo: 'Samsung J1 Ace', imei: '356438083065229', numero_serie: 'RV8J40V6VJV', condicion: 'usado', fecha_alta: '2022-07-01' },
    { codigo: 'VIEJO-011', marca_modelo: 'Samsung J2 Core', imei: '356193103124692', numero_serie: '9355', condicion: 'usado', fecha_alta: '2026-12-30' },
    { codigo: 'VIEJO-012', marca_modelo: 'Motorola Moto C', imei: '356483081868091', numero_serie: 'ZW32274DLR', condicion: 'usado', fecha_alta: '2022-05-04' },
    { codigo: 'VIEJO-013', marca_modelo: 'Motorola Moto C', imei: '356483081868182', numero_serie: 'ZW3226V7MQ', condicion: 'usado', fecha_alta: '2022-05-20' },
    { codigo: 'VIEJO-014', marca_modelo: 'Samsung J1 Ace', imei: '356438083323693', numero_serie: 'RV8J41B11HE', condicion: 'usado', fecha_alta: '2022-09-27' },
    { codigo: 'VIEJO-015', marca_modelo: 'Samsung J2 Core', imei: '356193103122233', numero_serie: 'R28M7119FQD', condicion: 'usado', fecha_alta: '2022-05-27' },
    { codigo: 'VIEJO-016', marca_modelo: 'Nokia N1616', imei: '012662001692337', numero_serie: '6174', condicion: 'usado', fecha_alta: '2015-07-02' },
    { codigo: 'VIEJO-017', marca_modelo: 'Motorola Moto G9 Plus', imei: '', numero_serie: '', condicion: 'usado', fecha_alta: '2016-10-19' },
    { codigo: 'VIEJO-018', marca_modelo: 'Samsung A03 Core', imei: '351517232588374', numero_serie: 'R7MRC046J7D', condicion: 'usado', fecha_alta: '2022-06-08' },
    { codigo: 'VIEJO-019', marca_modelo: 'Motorola Moto E', imei: '359311051930129', numero_serie: '8553', condicion: 'usado', fecha_alta: '2015-03-19' },
    { codigo: 'VIEJO-020', marca_modelo: 'Sony Xperia M2', imei: '357483061079346', numero_serie: '', condicion: 'usado', fecha_alta: '2015-09-25' },
    { codigo: 'VIEJO-021', marca_modelo: 'Samsung J1 Ace', imei: '356438083012114', numero_serie: '3500', condicion: 'usado', fecha_alta: '2016-07-06' },
    { codigo: 'VIEJO-022', marca_modelo: 'Samsung Core Prime', imei: '359463064676379', numero_serie: '7620', condicion: 'usado', fecha_alta: '2015-11-23' },
    { codigo: 'VIEJO-023', marca_modelo: 'Samsung A03 Core', imei: '351517232563419', numero_serie: 'R7MRC044FKH', condicion: 'usado', fecha_alta: '2022-05-14' },
    { codigo: 'VIEJO-024', marca_modelo: 'Vivo Y01', imei: '', numero_serie: '', condicion: 'usado', fecha_alta: '2022-05-17' },
    { codigo: 'VIEJO-025', marca_modelo: 'Nokia 105', imei: '357705103511484', numero_serie: '', condicion: 'usado', fecha_alta: '2026-12-30' },
    { codigo: 'VIEJO-026', marca_modelo: 'Nokia 105', imei: '357705103512599', numero_serie: '', condicion: 'usado', fecha_alta: '2026-12-30' },
    { codigo: 'VIEJO-027', marca_modelo: 'Samsung J1 Ace', imei: '356438083011652', numero_serie: '3810', condicion: 'usado', fecha_alta: '2015-01-10' },
    { codigo: 'VIEJO-028', marca_modelo: 'Samsung J1 Ace', imei: '356438083011793', numero_serie: '2204', condicion: 'usado', fecha_alta: '2018-09-07' },
    { codigo: 'VIEJO-029', marca_modelo: 'Motorola G22', imei: '352322313098230', numero_serie: 'ZT322D3VPF', condicion: 'usado', fecha_alta: '2022-08-16' },
    { codigo: 'VIEJO-030', marca_modelo: 'Samsung J2 Core', imei: '356193103124742', numero_serie: '', condicion: 'usado', fecha_alta: '2015-03-03' },
    { codigo: 'VIEJO-031', marca_modelo: 'Samsung A03 Core', imei: '351517232590529', numero_serie: 'R7MRC03S0WD', condicion: 'usado', fecha_alta: '2022-06-08' },
    { codigo: 'VIEJO-032', marca_modelo: 'Nokia 105', imei: '357705103513118', numero_serie: '', condicion: 'usado', fecha_alta: '2026-12-30' },
    { codigo: 'VIEJO-033', marca_modelo: 'Motorola Moto C', imei: '356483081867002', numero_serie: 'ZW3226V4KL', condicion: 'usado', fecha_alta: '2022-05-24' },
    { codigo: 'VIEJO-034', marca_modelo: 'Samsung J2 Core', imei: '356193103134394', numero_serie: 'R28M711AKKZ', condicion: 'usado', fecha_alta: '2026-12-30' },
    { codigo: 'VIEJO-035', marca_modelo: 'Nokia N1616', imei: '012876004993480', numero_serie: '5340', condicion: 'usado', fecha_alta: '2026-12-30' },
    { codigo: 'VIEJO-036', marca_modelo: 'LG K8', imei: '354651083144958', numero_serie: '1670', condicion: 'usado', fecha_alta: '2022-03-25' },
    { codigo: 'VIEJO-037', marca_modelo: 'Samsung J2 Core', imei: '351892110265845', numero_serie: '', condicion: 'usado', fecha_alta: '2020-02-04' },
    { codigo: 'VIEJO-038', marca_modelo: 'Samsung A03 Core', imei: '351517232623775', numero_serie: 'R7MRC03ZRDP', condicion: 'usado', fecha_alta: '2022-05-24' },
  ];

  const DATOS_LINEAS = [
    { numero: '11-68227483', sim: '8954314165068834425', abono: 'Control 4GB', estado: 'en_uso' },
    { numero: '11-50048531', sim: '8954318216006425143', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '11-68227481', sim: '8954318185070894718', abono: '', estado: 'en_uso' },
    { numero: '11-68227484', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '11-26650282', sim: '89543122120932529000', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '351-5303867', sim: '8954318216084894731', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '351-5649311', sim: '8954318224047075224', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '351-5649316', sim: '89543141650594390690', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '351-8722284', sim: '89543141650594391350', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-418848', sim: '8954310174036721312', abono: 'Control 1GB', estado: 'alarma' },
    { numero: '351-6651128', sim: '8954318224062559847', abono: 'Control 2GB', estado: 'en_uso' },
    { numero: '3564-415184', sim: '8954314151578742068', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '351-3473906', sim: '8954318224062493369', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '351-3028064', sim: '8954318224062493377', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '351-3484011', sim: '8954318224062493369', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '351-3474070', sim: '8954318224062493351', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '341-5152305', sim: '8954318224061169184', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-502592', sim: '8954310163038704269', abono: 'Libre 25GB', estado: 'en_uso' },
    { numero: '3564-413269', sim: '8954314165068834748', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-500756', sim: '8954310176093738162', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-505031', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-418847', sim: '8954310196071970934', abono: 'Libre 8GB', estado: 'en_uso' },
    { numero: '3564-631587', sim: '8954316124242589619', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-605351', sim: '8954310194051926075', abono: 'Libre 8GB', estado: 'en_uso' },
    { numero: '3564-631588', sim: '8954310182018931890', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-642647', sim: '8954310196071973706', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-562641', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-570772', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-225269', sim: '89543122120932529180', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-413276', sim: '8954314165059439101', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-630291', sim: '8954318211095515813', abono: '', estado: 'en_uso' },
    { numero: '3564-631577', sim: '8954318216084893105', abono: '', estado: 'en_uso' },
    { numero: '3564-500765', sim: '8954310176087957315', abono: '', estado: 'en_uso' },
    { numero: '3564-563571', sim: '8954314153323569994', abono: '', estado: 'en_uso' },
    { numero: '3564-644468', sim: '', abono: '', estado: 'en_uso' },
    { numero: '3564-603507', sim: '8954314165059439671', abono: '', estado: 'en_uso' },
    { numero: '3564-603591', sim: '8954314165064520838', abono: '', estado: 'en_uso' },
    { numero: '3564-679987', sim: '8954314165064487574', abono: '', estado: 'en_uso' },
    { numero: '3564-563565', sim: '8954314165059439572', abono: '', estado: 'en_uso' },
    { numero: '3564-500784', sim: '8954314165064066238', abono: '', estado: 'en_uso' },
    { numero: '3564-562048', sim: '8954314165064521083', abono: '', estado: 'en_uso' },
    { numero: '3564-565473', sim: '8954318216084893097', abono: '', estado: 'en_uso' },
    { numero: '3564-502570', sim: '8954314151579324155', abono: '', estado: 'en_uso' },
    { numero: '3564-562809', sim: '8954314165059439309', abono: '', estado: 'en_uso' },
    { numero: '3564-562059', sim: '8954314165059439234', abono: '', estado: 'en_uso' },
    { numero: '3564-621560', sim: '8954310213008010930', abono: '', estado: 'en_uso' },
    { numero: '3564-566345', sim: '8954318216084887156', abono: '', estado: 'en_uso' },
    { numero: '3564-584732', sim: '89543141650594397880', abono: '', estado: 'en_uso' },
    { numero: '3564-415185', sim: '8954310182016427917', abono: '', estado: 'en_uso' },
    { numero: '351-5303865', sim: '8954314165064486873', abono: '', estado: 'en_uso' },
    { numero: '3564-225276', sim: '', abono: '', estado: 'en_uso' },
    { numero: '3564-562608', sim: '8954310194053186686', abono: '', estado: 'en_uso' },
    { numero: '3564-588908', sim: '8954310213007967247', abono: '', estado: 'en_uso' },
    { numero: '3576-412309', sim: '8954310196071973714', abono: '', estado: 'en_uso' },
    { numero: '3564-679988', sim: '8954310196071973698', abono: '', estado: 'en_uso' },
    { numero: '3564-648449', sim: '8954310182016462427', abono: '', estado: 'en_uso' },
    { numero: '3564-225270', sim: '8954310213008010856', abono: '', estado: 'en_uso' },
    { numero: '3564-594601', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-225271', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-225273', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-225274', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-225272', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-613373', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-413268', sim: '89543141650644871370', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-603611', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-500793', sim: '89543182160080862400', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-413270', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-563580', sim: '8954318143269838137', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-563519', sim: '8954318224062537405', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-412676', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-500770', sim: '', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-500738', sim: '8954310213008010914', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '351-3292042', sim: '8954314153324004553', abono: 'Libre 8GB', estado: 'en_uso' },
    { numero: '3564-500782', sim: '8954312184059198338', abono: 'Libre 8GB', estado: 'en_uso' },
    { numero: '3564-638295', sim: '8954310216020500879', abono: 'Control 1GB', estado: 'en_uso' },
    { numero: '3564-567200', sim: '8954314155349379167', abono: 'Libre 8GB', estado: 'en_uso' },
    { numero: '3564-603608', sim: '', abono: 'Control 5GB', estado: 'en_uso' },
    { numero: '3564-337072', sim: '8954314153323610723', abono: 'Control 5GB', estado: 'en_uso' },
    { numero: '3564-581647', sim: '8954310194053237976', abono: 'Control 5GB', estado: 'en_uso' },
    { numero: '3564-582838', sim: '', abono: 'Control 1GB', estado: 'libre' },
    { numero: '3564-562369', sim: '', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-413273', sim: '8954310196097344262', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-573952', sim: '', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-678164', sim: '8954310122138137598', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-630290', sim: '8954314165059439382', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-588906', sim: '89543122120932529420', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-500779', sim: '8954318224062495182', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-502608', sim: '8954318224062495174', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-584261', sim: '89543122120932529340', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-415892', sim: '89543122120932529260', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-620140', sim: '8954314165064487475', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-562142', sim: '89543141650645207960', abono: 'CML11', estado: 'alarma' },
    { numero: '341-5601902', sim: '8954318216084931796', abono: 'CML11', estado: 'alarma' },
    { numero: '3772-506565', sim: '8954314151492603164', abono: 'CML11', estado: 'alarma' },
    { numero: '341-5609490', sim: '8954312184051228976', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-631523', sim: '8954314165064487186', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-678163', sim: '89543141650645209780', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-502593', sim: '', abono: 'CML11', estado: 'alarma' },
    { numero: '3564-571667', sim: '', abono: '', estado: 'libre' },
  ];

  // responsable_externo: respaldo cuando no hay dni (o el dni no resuelve
  // contra fichadas_legajos) -- cubre oficinas/sectores y familiares de
  // los dueños que tienen un equipo entregado sin ser empleados.
  const DATOS_MOVIMIENTOS = [
    { fecha: '2022-04-25', codigo_equipo: 'CEL-041', dni: '', responsable_externo: 'Astrada (Oficina Buenos Aires)', numero_linea: '11-68227483', observaciones: '' },
    { fecha: '2026-09-16', codigo_equipo: 'CEL-042', dni: '', responsable_externo: 'Colman Duarte Hugo (Depósito Codini)', numero_linea: '11-50048531', observaciones: '' },
    { fecha: '2026-06-02', codigo_equipo: 'CEL-043', dni: '', responsable_externo: 'Reparto Buenos Aires', numero_linea: '11-68227484', observaciones: '' },
    { fecha: '2024-09-26', codigo_equipo: 'CEL-044', dni: '', responsable_externo: 'Lucas Ares', numero_linea: '11-26650282', observaciones: '' },
    { fecha: '2022-05-14', codigo_equipo: 'CEL-045', dni: '', responsable_externo: 'Oficina Córdoba', numero_linea: '351-5303867', observaciones: '' },
    { fecha: '2024-09-26', codigo_equipo: 'CEL-046', dni: '', responsable_externo: 'Bruno Carossio', numero_linea: '351-5649311', observaciones: '' },
    { fecha: '2022-05-05', codigo_equipo: 'CEL-047', dni: '', responsable_externo: 'Tesorería Córdoba', numero_linea: '351-5649316', observaciones: '' },
    { fecha: '2022-05-07', codigo_equipo: 'CEL-048', dni: '', responsable_externo: 'Cotizaciones Córdoba', numero_linea: '351-8722284', observaciones: '' },
    { fecha: '2025-02-05', codigo_equipo: 'CEL-049', dni: '', responsable_externo: 'Administración Córdoba', numero_linea: '351-6651128', observaciones: '' },
    { fecha: '2016-10-07', codigo_equipo: 'CEL-050', dni: '', responsable_externo: 'Carossio Carlos', numero_linea: '3564-502592', observaciones: '' },
    { fecha: '2022-04-28', codigo_equipo: 'CEL-051', dni: '', responsable_externo: 'Brusa Julio (Tráfico)', numero_linea: '3564-413269', observaciones: '' },
    { fecha: '2023-02-03', codigo_equipo: 'CEL-052', dni: '', responsable_externo: 'Andres Pioli', numero_linea: '3564-500756', observaciones: '' },
    { fecha: '2024-06-12', codigo_equipo: 'CEL-053', dni: '', responsable_externo: 'Oficina Central', numero_linea: '3564-505031', observaciones: '' },
    { fecha: '2019-08-26', codigo_equipo: 'CEL-054', dni: '', responsable_externo: 'Vairolatti Raúl', numero_linea: '3564-418847', observaciones: '' },
    { fecha: '2022-05-17', codigo_equipo: 'CEL-055', dni: '', responsable_externo: 'Sistemas', numero_linea: '3564-631587', observaciones: '' },
    { fecha: '2019-11-19', codigo_equipo: 'CEL-056', dni: '', responsable_externo: 'Carossio Guido', numero_linea: '3564-605351', observaciones: '' },
    { fecha: '2022-05-17', codigo_equipo: 'CEL-057', dni: '', responsable_externo: 'Serrano Belén (Carga completa)', numero_linea: '3564-631588', observaciones: '' },
    { fecha: '2022-04-28', codigo_equipo: 'CEL-058', dni: '', responsable_externo: 'Hilbe Yanina (Tráfico)', numero_linea: '3564-642647', observaciones: '' },
    { fecha: '2023-07-12', codigo_equipo: 'CEL-059', dni: '', responsable_externo: 'Mauro (Documental)', numero_linea: '3564-562641', observaciones: 'IMEI duplicado con otro equipo, pendiente de verificar y corregir.' },
    { fecha: '2022-11-15', codigo_equipo: 'CEL-060', dni: '', responsable_externo: 'Juarez Agostina (Pagos)', numero_linea: '3564-570772', observaciones: '' },
    { fecha: '2023-02-01', codigo_equipo: 'CEL-061', dni: '', responsable_externo: 'Bettina (RRHH)', numero_linea: '3564-225269', observaciones: '' },
    { fecha: '2023-07-12', codigo_equipo: 'CEL-062', dni: '', responsable_externo: 'Piovano Agustín (Facturación)', numero_linea: '3564-413276', observaciones: '' },
    { fecha: '2026-10-27', codigo_equipo: 'CEL-063', dni: '25217162', responsable_externo: '', numero_linea: '3564-644468', observaciones: '' },
    { fecha: '2025-08-19', codigo_equipo: 'CEL-064', dni: '24522181', responsable_externo: '', numero_linea: '3564-679987', observaciones: '' },
    { fecha: '2025-01-07', codigo_equipo: 'CEL-065', dni: '20699615', responsable_externo: '', numero_linea: '3564-562608', observaciones: '' },
    { fecha: '2025-01-14', codigo_equipo: 'CEL-066', dni: '', responsable_externo: 'Bracamonte Lucas', numero_linea: '3564-594601', observaciones: '' },
    { fecha: '2025-08-12', codigo_equipo: 'CEL-067', dni: '30421433', responsable_externo: '', numero_linea: '3564-225271', observaciones: '' },
    { fecha: '2026-02-09', codigo_equipo: 'CEL-068', dni: '34684586', responsable_externo: '', numero_linea: '3564-225273', observaciones: '' },
    { fecha: '2026-05-18', codigo_equipo: 'CEL-069', dni: '36559408', responsable_externo: '', numero_linea: '3564-225274', observaciones: '' },
    { fecha: '2026-08-12', codigo_equipo: 'CEL-070', dni: '36011702', responsable_externo: '', numero_linea: '3564-225272', observaciones: '' },
    { fecha: '2022-04-26', codigo_equipo: 'CEL-071', dni: '', responsable_externo: 'Oficina Carga General', numero_linea: '3564-413268', observaciones: '' },
    { fecha: '2025-04-09', codigo_equipo: 'CEL-072', dni: '', responsable_externo: 'Díaz Mauricio', numero_linea: '3564-603611', observaciones: '' },
    { fecha: '2025-12-05', codigo_equipo: 'CEL-073', dni: '', responsable_externo: 'Fino Ariel', numero_linea: '3564-500793', observaciones: '' },
    { fecha: '2024-09-23', codigo_equipo: 'CEL-074', dni: '', responsable_externo: 'Martini', numero_linea: '3564-563580', observaciones: '' },
    { fecha: '2026-06-01', codigo_equipo: 'CEL-075', dni: '', responsable_externo: 'Acosta Ezequiel', numero_linea: '3564-563519', observaciones: '' },
    { fecha: '2026-04-21', codigo_equipo: 'CEL-076', dni: '', responsable_externo: 'Coronel Julio (Sereno)', numero_linea: '3564-412676', observaciones: '' },
    { fecha: '2025-05-27', codigo_equipo: 'CEL-077', dni: '', responsable_externo: 'Giuggia Julián (Mantenimiento)', numero_linea: '3564-500770', observaciones: '' },
    { fecha: '2025-02-18', codigo_equipo: 'CEL-078', dni: '', responsable_externo: 'Rodriguez Camila (Mantenimiento)', numero_linea: '3564-500738', observaciones: '' },
    { fecha: '2025-06-26', codigo_equipo: 'CEL-079', dni: '', responsable_externo: 'Romina', numero_linea: '3564-500782', observaciones: '' },
    { fecha: '2026-04-21', codigo_equipo: 'CEL-080', dni: '', responsable_externo: 'Ezequiel Benasar', numero_linea: '3564-581647', observaciones: '' },
    { fecha: '2026-12-30', codigo_equipo: 'VIEJO-001', dni: '', responsable_externo: 'Aguirre Ceferino', numero_linea: '351-3484011', observaciones: 'Fecha de entrega real desconocida; se usa la fecha de carga inicial como referencia.' },
    { fecha: '2022-05-20', codigo_equipo: 'VIEJO-002', dni: '32068680', responsable_externo: '', numero_linea: '3564-630291', observaciones: '' },
    { fecha: '2022-05-16', codigo_equipo: 'VIEJO-003', dni: '', responsable_externo: 'Arias Joaquin', numero_linea: '3564-631577', observaciones: '' },
    { fecha: '2018-04-18', codigo_equipo: 'VIEJO-004', dni: '26575502', responsable_externo: '', numero_linea: '3564-500765', observaciones: '' },
    { fecha: '2017-11-08', codigo_equipo: 'VIEJO-005', dni: '31480788', responsable_externo: '', numero_linea: '3564-563571', observaciones: '' },
    { fecha: '2025-01-13', codigo_equipo: 'VIEJO-006', dni: '', responsable_externo: 'Carreño', numero_linea: '3564-613373', observaciones: 'IMEI duplicado con otro equipo, pendiente de verificar y corregir. Se entregó usado' },
    { fecha: '2026-12-30', codigo_equipo: 'VIEJO-007', dni: '', responsable_externo: 'Enrique Victor', numero_linea: '341-5152305', observaciones: 'Fecha de entrega real desconocida; se usa la fecha de carga inicial como referencia.' },
    { fecha: '2015-07-02', codigo_equipo: 'VIEJO-008', dni: '', responsable_externo: 'Fernandez (verificar)', numero_linea: '3564-603507', observaciones: '' },
    { fecha: '2020-01-31', codigo_equipo: 'VIEJO-009', dni: '26098474', responsable_externo: '', numero_linea: '3564-603591', observaciones: '' },
    { fecha: '2022-07-01', codigo_equipo: 'VIEJO-010', dni: '34177519', responsable_externo: '', numero_linea: '3564-563565', observaciones: '' },
    { fecha: '2026-12-30', codigo_equipo: 'VIEJO-011', dni: '36185182', responsable_externo: '', numero_linea: '3564-500784', observaciones: 'Fecha de entrega real desconocida; se usa la fecha de carga inicial como referencia.' },
    { fecha: '2022-05-04', codigo_equipo: 'VIEJO-012', dni: '24778663', responsable_externo: '', numero_linea: '3564-562048', observaciones: '' },
    { fecha: '2022-05-20', codigo_equipo: 'VIEJO-013', dni: '30499259', responsable_externo: '', numero_linea: '3564-565473', observaciones: '' },
    { fecha: '2022-09-27', codigo_equipo: 'VIEJO-014', dni: '', responsable_externo: 'Lips', numero_linea: '3564-413270', observaciones: '' },
    { fecha: '2022-05-27', codigo_equipo: 'VIEJO-015', dni: '24778672', responsable_externo: '', numero_linea: '3564-502570', observaciones: '' },
    { fecha: '2015-07-02', codigo_equipo: 'VIEJO-016', dni: '', responsable_externo: 'Mangiafico', numero_linea: '3564-415184', observaciones: '' },
    { fecha: '2016-10-19', codigo_equipo: 'VIEJO-017', dni: '', responsable_externo: 'Marcos Zuazaga', numero_linea: '3564-567200', observaciones: '' },
    { fecha: '2022-06-08', codigo_equipo: 'VIEJO-018', dni: '32802684', responsable_externo: '', numero_linea: '3564-562809', observaciones: '' },
    { fecha: '2015-03-19', codigo_equipo: 'VIEJO-019', dni: '', responsable_externo: 'Pacheco (esposa)', numero_linea: '3564-603608', observaciones: '' },
    { fecha: '2015-09-25', codigo_equipo: 'VIEJO-020', dni: '', responsable_externo: 'Pacheco (hijo)', numero_linea: '3564-337072', observaciones: '' },
    { fecha: '2016-07-06', codigo_equipo: 'VIEJO-021', dni: '22647969', responsable_externo: '', numero_linea: '3564-562059', observaciones: '' },
    { fecha: '2015-11-23', codigo_equipo: 'VIEJO-022', dni: '', responsable_externo: 'Paola', numero_linea: '351-3292042', observaciones: '' },
    { fecha: '2022-05-14', codigo_equipo: 'VIEJO-023', dni: '23018390', responsable_externo: '', numero_linea: '3564-621560', observaciones: '' },
    { fecha: '2022-05-17', codigo_equipo: 'VIEJO-024', dni: '31615010', responsable_externo: '', numero_linea: '3564-566345', observaciones: '' },
    { fecha: '2026-12-30', codigo_equipo: 'VIEJO-025', dni: '', responsable_externo: 'Ramallo Carlos', numero_linea: '351-3028064', observaciones: 'Fecha de entrega real desconocida; se usa la fecha de carga inicial como referencia.' },
    { fecha: '2026-12-30', codigo_equipo: 'VIEJO-026', dni: '', responsable_externo: 'Ramallo Juan', numero_linea: '351-3473906', observaciones: 'Fecha de entrega real desconocida; se usa la fecha de carga inicial como referencia.' },
    { fecha: '2015-01-10', codigo_equipo: 'VIEJO-027', dni: '22647862', responsable_externo: '', numero_linea: '3564-584732', observaciones: '' },
    { fecha: '2018-09-07', codigo_equipo: 'VIEJO-028', dni: '23577918', responsable_externo: '', numero_linea: '3564-415185', observaciones: '' },
    { fecha: '2022-08-16', codigo_equipo: 'VIEJO-029', dni: '', responsable_externo: 'Romina Hijo', numero_linea: '3564-638295', observaciones: '' },
    { fecha: '2015-03-03', codigo_equipo: 'VIEJO-030', dni: '24522441', responsable_externo: '', numero_linea: '351-5303865', observaciones: '' },
    { fecha: '2022-06-08', codigo_equipo: 'VIEJO-031', dni: '30091911', responsable_externo: '', numero_linea: '3564-225276', observaciones: '' },
    { fecha: '2026-12-30', codigo_equipo: 'VIEJO-032', dni: '', responsable_externo: 'Salatin Marcos', numero_linea: '351-3474070', observaciones: 'Fecha de entrega real desconocida; se usa la fecha de carga inicial como referencia.' },
    { fecha: '2022-05-24', codigo_equipo: 'VIEJO-033', dni: '22647401', responsable_externo: '', numero_linea: '3564-588908', observaciones: '' },
    { fecha: '2026-12-30', codigo_equipo: 'VIEJO-034', dni: '30866205', responsable_externo: '', numero_linea: '3576-412309', observaciones: 'Fecha de entrega real desconocida; se usa la fecha de carga inicial como referencia.' },
    { fecha: '2026-12-30', codigo_equipo: 'VIEJO-035', dni: '', responsable_externo: 'Varela', numero_linea: '11-68227481', observaciones: 'Fecha de entrega real desconocida; se usa la fecha de carga inicial como referencia.' },
    { fecha: '2022-03-25', codigo_equipo: 'VIEJO-036', dni: '', responsable_externo: 'Vega Jorge', numero_linea: '3564-679988', observaciones: '' },
    { fecha: '2020-02-04', codigo_equipo: 'VIEJO-037', dni: '28922498', responsable_externo: '', numero_linea: '3564-648449', observaciones: '' },
    { fecha: '2022-05-24', codigo_equipo: 'VIEJO-038', dni: '32105397', responsable_externo: '', numero_linea: '3564-225270', observaciones: '' },
  ];

  const equiposColl = dao.findCollectionByNameOrId("celulares_equipos");
  const equipoPorCodigo = new Map();
  DATOS_EQUIPOS.forEach((d) => {
    const r = new Record(equiposColl, {
      codigo: d.codigo, marca_modelo: d.marca_modelo, imei: d.imei,
      numero_serie: d.numero_serie || "", condicion: d.condicion,
      fecha_alta: d.fecha_alta, estado: "disponible",
    });
    dao.saveRecord(r);
    equipoPorCodigo.set(d.codigo, r);
  });

  const lineasColl = dao.findCollectionByNameOrId("celulares_lineas");
  const lineaPorNumero = new Map();
  DATOS_LINEAS.forEach((d) => {
    const r = new Record(lineasColl, { numero: d.numero, sim: d.sim || "", abono: d.abono || "", estado: d.estado || "libre" });
    dao.saveRecord(r);
    lineaPorNumero.set(d.numero, r);
  });

  const movimientosColl = dao.findCollectionByNameOrId("celulares_movimientos");
  let sinPersona = 0;
  let sinNadie = 0;
  DATOS_MOVIMIENTOS.forEach((d) => {
    const equipo = equipoPorCodigo.get(d.codigo_equipo);
    if (!equipo) { console.log("seed_celulares: equipo no encontrado " + d.codigo_equipo); return; }

    let personaId = "";
    let responsableExterno = d.responsable_externo || "";
    let dniNoEncontrado = false;
    if (d.dni) {
      let persona = null;
      try { persona = dao.findFirstRecordByFilter("fichadas_legajos", "dni = {:d}", { d: d.dni }); } catch (e) { persona = null; }
      if (persona) {
        personaId = persona.id;
      } else {
        sinPersona++;
        dniNoEncontrado = true;
        console.log("seed_celulares: no se encontró persona con DNI " + d.dni + " para " + d.codigo_equipo + ", se usa responsable_externo de respaldo.");
        responsableExterno = responsableExterno || ("DNI " + d.dni + " no encontrado en fichadas_legajos");
      }
    }
    if (!personaId && !responsableExterno) {
      sinNadie++;
      console.log("seed_celulares: sin persona ni responsable_externo para " + d.codigo_equipo);
      return;
    }

    const linea = d.numero_linea ? lineaPorNumero.get(d.numero_linea) : null;
    let observaciones = "Carga inicial desde planilla depurada.";
    if (d.observaciones) observaciones += " " + d.observaciones;
    if (dniNoEncontrado) observaciones += " DNI " + d.dni + " no encontrado en fichadas_legajos, se usa responsable_externo de respaldo.";

    const movimiento = new Record(movimientosColl, {
      fecha: d.fecha, tipo: "entrega", equipo: equipo.id, persona: personaId,
      responsable_externo: personaId ? "" : responsableExterno,
      linea: linea ? linea.id : "", equipo_anterior: "", costo: null, taller: "",
      accesorios: "", acta_firmada: true, observaciones: observaciones,
      anulado: false, usuario: "Carga inicial",
    });
    dao.saveRecord(movimiento);
    equipo.set("estado", "entregado");
    dao.saveRecord(equipo);
    if (linea) { linea.set("estado", "en_uso"); dao.saveRecord(linea); }
  });
  console.log("seed_celulares: " + DATOS_EQUIPOS.length + " equipos, " + DATOS_LINEAS.length + " líneas, " + DATOS_MOVIMIENTOS.length + " movimientos de entrega (" + sinPersona + " con DNI no encontrado usando respaldo, " + sinNadie + " sin persona ni responsable_externo).");

  return null;
}, (db) => {
  // No se revierte: es una carga inicial de datos reales, igual que el
  // resto de los seeds de este repo (ej. 1789590000) -- no hay un "estado
  // anterior" al que volver.
  return null;
})
