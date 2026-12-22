# Longo Finance · Gestión de carteras

Página web de carteras (Portfolio, Alertas e Informes) servida por Google Apps Script sobre la planilla
"Carteras en vivo". Cada cambio que se sube a `main` dentro de `apps-script/` se publica solo en la misma
implementación, así que el link no cambia.

## Estructura
- `apps-script/Codigo.gs` — precios (Invertir Online, con Rava de respaldo), alertas de cheques, informes premarket, postmarket y semanal, y datos para la página.
- `apps-script/CargaNasini.gs` — carga diaria de la posición y los movimientos de Nasini que deja el robot en Drive.
- `apps-script/RobotGitHub.gs` — dispara el robot de Nasini en GitHub a las 18:00 y baja su resultado a Drive.
- `.github/workflows/nasini.yml` — el robot de Nasini corriendo en un servidor de GitHub (lo dispara la planilla).
- `apps-script/Index.html` — la página.
- `nasini-auto/` — robot que entra a Nasini (solo lectura): corre en GitHub y, de respaldo, en la Mac a las 18:45 (ver `nasini-auto/LEEME.md`).
- `informes/` — informe mensual en PDF por cliente, a partir de los datos del mes que baja la Mac.
  `informes/periodo.py` arma el trimestral y el anual: rentabilidad de Nasini (pesos y dólares, mes a mes) contra
  inflación (INDEC), plazo fijo (BCRA), dólar oficial y MEP, Merval, S&P 500 y riesgo país, con gráficos; el anual suma
  las perspectivas del año siguiente (`informes/perspectivas_AAAA.json`, para revisar y editar cada diciembre). La Mac lo
  corre sola desde el 15 de enero, abril, julio y octubre (`nasini.py periodo --periodo 2026-T4` o `2026` para hacerlo a mano).
  Sin la Mac lo hace el robot de GitHub: la planilla se lo pide sola en esas mismas fechas, y para períodos anteriores está el
  menú Carteras → "Informes trimestrales o anuales (GitHub)" (o en GitHub, Actions → Robot de Nasini → Run workflow, campo
  *periodo*). Los PDF quedan en *Nasini automático/periodos* y aparecen en el portal.
- **Evolución del patrimonio hacia atrás:** menú Carteras → "Evolución del patrimonio desde Nasini (GitHub)" (o Actions →
  Robot de Nasini → campo *historial* con AAAA-MM-DD, o en la Mac `nasini.py historial --desde 2025-01-01`). Trae de la
  rentabilidad Dietz de Nasini el patrimonio al cierre de cada mes y la planilla lo agrega a la hoja oculta "Historial portal"
  antes del primer cierre diario de cada cuenta (columna Origen = Nasini). Si el archivo ya está en Drive
  (*Nasini automático/historial/dietz_mensual.json*), `cargarHistorialNasiniAhora` lo vuelve a cargar.
- `apps-script/appsscript.json` — configuración del proyecto (zona horaria y acceso a la app web).
- `.github/workflows/deploy.yml` — publicación automática.

## Configuración (una sola vez)
1. En https://script.google.com/home/usersettings activar **API de Google Apps Script**.
2. En la Terminal de la Mac (requiere Node.js):
   ```bash
   npx @google/clasp@2.4.2 login
   ```
   Se abre el navegador: elegir la cuenta dueña de la planilla y aceptar. Después copiar el archivo de credenciales:
   ```bash
   cat ~/.clasprc.json | pbcopy
   ```
3. En GitHub → repositorio → **Settings → Secrets and variables → Actions**:
   - pestaña **Secrets** → *New repository secret*: nombre `CLASPRC_JSON`, valor: pegar lo copiado.
   - pestaña **Variables** → *New repository variable*:
     - `SCRIPT_ID`: Apps Script → ⚙ Configuración del proyecto → ID de la secuencia de comandos.
     - `DEPLOYMENT_ID`: Apps Script → Implementar → Gestionar implementaciones → ID de la implementación de la app web.
4. GitHub → **Actions → Publicar en Apps Script → Run workflow** para probar.

## Informe semanal (presentación)
Se ve como una presentación compacta de 4 diapositivas 16:9: resumen (resultado, claves y mercado), carteras (resultado por
cuenta y especies que más sumaron y restaron), mercados (riesgo país, MEP y el mundo) y agenda con titulares. Se navega con los botones, las flechas del teclado o deslizando el dedo;
tiene pantalla completa e "Imprimir / PDF" genera una página por diapositiva. En el teléfono las diapositivas se apilan.

## Informes → Balances
Análisis de los balances de las empresas en cartera (CEDEARs y acciones locales con ADR), con el mismo formato que el documento
"Análisis de Balances": una pestaña por empresa con el análisis integral (negocio y foso, salud financiera, valoración y escenarios,
riesgos, potencial, mirada institucional, debate alcista y bajista, en tus carteras) y el detalle del último informe (resultados,
valuación, por qué se mueve la acción, qué mirar, guidance y proyecciones de analistas, fuentes y datos no verificados).

- Hoja **Balances** de la planilla (se crea sola): `Fecha | Ticker | Empresa | Período | Análisis (Markdown)`, un análisis por fila.
  El Markdown admite títulos (`#` a `####`), párrafos, **negrita**, *cursiva*, enlaces `https://`, listas, tablas con `|` y citas `>`.
  Una celda admite hasta 50.000 caracteres.
- Gráficos dentro del análisis: un bloque ` ```svg ` con un SVG ya armado (así vinieron los del documento, con los colores del tema
  de la app) o un bloque ` ```grafico ` con un JSON que la app dibuja: `{"tipo":"barras","titulo","subtitulo","series":[…],"filas":[{"x","valores":[…]}]}`
  o `{"tipo":"objetivo","titulo","subtitulo","minimo","promedio","maximo","precio"}`. Los análisis que genera Claude traen
  el de ingresos y flujo libre y el de precio objetivo.
- Los genera la propia app, sin tareas externas: el disparador `balancesIA` (cada hora) detecta con TradingView qué empresas
  en cartera presentaron balance después de su último análisis y, desde las 21 h, manda hasta 3 por día a Claude por la API de
  lotes con búsqueda web; alrededor de una hora después agrega los análisis a la hoja. Las empresas en cartera sin ningún
  análisis (balance de los últimos 120 días) se completan de a 3 por día. Requiere la propiedad `ANTHROPIC_API_KEY` (la misma
  de la portada de los informes); también se puede lanzar desde el menú Carteras → "Analizar balances de empresas en cartera".
  A Claude se le pasan solo datos agregados de la cartera (cantidad de cuentas, peso promedio y resultado), sin nombres.
  También se pueden agregar filas a mano.
- Para cargar análisis hechos fuera de la app, se sube a Drive un archivo `balances-importar.json` con filas
  `[fecha, ticker, empresa, período, Markdown]`: en la siguiente hora la app lo pasa a la hoja (si ya hay un análisis con el mismo ticker, fecha y período,
  le reemplaza el texto) y lo manda a la papelera.
- La app muestra el análisis más nuevo de cada empresa (los anteriores, en el selector de versiones), la tenencia actual de las
  cuentas en esa empresa con los precios del día y los próximos balances de lo que hay en cartera (60 días, TradingView).
- En la hoja quedan nombres de cuentas y posiciones dentro del análisis: viaja solo por Drive, no por el repositorio.

## Informes → Oportunidades
Informe de oportunidades de mercado y rotaciones de activos en cartera. Solo propone reducir o rotar tenencias con
**ganancia en dólares**, y solo en las cuentas donde esa tenencia gana en dólares; las que están en pérdida se informan pero no se tocan.

- **Versión por reglas (sin costo, la que corre siempre):** la arma la propia app, sin IA ni claves, desde el disparador horario de
  balances: los días hábiles desde las 19 h (una vez por día; si se vuelve a generar, reemplaza el del día), o en la primera hora si
  todavía no hay ninguno. También desde el menú Carteras → "Generar informe de oportunidades". Al cambiar el formato
  (`OPO_REGLAS_VER` en `Codigo.gs`) se rehace en la hora siguiente. El informe es corto:
  - **Ideas para hoy** (hasta 10, cada una con dónde, cuánto y por qué), en este orden:
    1. Rotar o vender acciones y CEDEARs con ganancia en USD que perdieron la media de 200 ruedas con MACD negativo, o tomar un
       tercio de ganancia (15% o más con sobrecompra, el objetivo de los analistas cerca o más de 35% sobre la media de 200). Destino:
       un CEDEAR con volumen en BYMA que pase el filtro (más de USD 10.000 millones, sobre la media de 200, RSI 40–68, impulso
       positivo, 10% o más hasta el objetivo, consenso comprador), del mismo sector o de uno que no esté en cartera.
    2. Bonos con ganancia en USD: rotar si otro Global o Bonar de duration parecida rinde 0,75 p. p. más (1,5 si cambia de ley, con
       advertencia); acortar duration si el riesgo país subió más de 10% en 30 días; ON con paridad mayor a 105% y TIR menor a 6%.
    3. Pesos sin colocar (desde $ 2 M por cuenta, hoja Cuentas: efectivo neto + movimientos + cheques acreditados): la Lecap o
       Boncap de hasta 200 días que más rinde, si supera a la caución por más de 1 p. p.; si no, caución. Dólares sin colocar (desde
       US$ 2.000): el Global o Bonar de duration hasta 2,5 que más rinde.
    4. Tasa en pesos contra el futuro de dólar del mismo vencimiento (mayorista, ROFEX en TradingView): si la letra rinde 2,5 p. p.
       más que la tasa implícita, letra + compra del futuro; si rinde 2,5 p. p. menos, compra de dólares + venta del futuro.
    5. Concentración: una acción o CEDEAR con más del 30% de la cartera de una cuenta.
    6. Aumentar las tenencias con tendencia alcista, recorrido hasta el objetivo y consenso comprador.
    7. Hasta tres ideas de compra (CEDEARs que pasan el filtro, uno por sector) y los balances de empresas en cartera de los
       próximos 14 días.
  - **Tenencias revisadas** (una tabla con resultado en USD, señal y propuesta), **Datos del día** (riesgo país, dólares, caución,
    futuro y diferencial de ley) y los criterios.
- **Informe completo (bancos, consultoras, guías y balances oficiales):** lo escribe una tarea programada de Claude en la nube
  (los domingos; también se puede pedir en el chat) y lo deja en Drive como `oportunidades-importar.json`, con filas
  `[fecha AAAA-MM-DD, Markdown]`. El disparador horario lo importa a la hoja (si ya hay un informe completo de esa fecha, lo
  reemplaza; los informes por reglas no se tocan) y manda el archivo a la papelera. Cuando el último informe es el de reglas,
  la página muestra un botón "Ver informe completo"; en el selector cada informe dice si es "completo" o "por reglas".
- **Análisis de balances sin la clave:** una tarea programada de Claude en la nube, de lunes a viernes a la noche, escribe los
  análisis de las empresas en cartera que presentaron balance y los deja en Drive como `balances-importar.json`.
- **Versión con Claude (opcional, paga):** si se carga `ANTHROPIC_API_KEY` (menú Carteras → "Configurar la clave de Claude"), además
  los domingos desde las 10 h la app manda a Claude (API de lotes, con búsqueda web) los mismos datos y agrega un informe con citas
  de bancos, ALyCs, consultoras y especialistas. Sin la clave, esta parte no corre y no cuesta nada.
- Hoja **Oportunidades** (se crea sola): `Fecha | Informe (Markdown)`, un informe por fila; la app muestra el último y deja abrir los anteriores.

## Informes premarket y postmarket (estilo diario)
Cada informe arma una portada (titular, bajada, claves del día y mapa de mercados), las noticias del día con resumen e imagen
(Ámbito, Infobae, El Cronista, La Nación, CNBC, MarketWatch, Yahoo Finance y Google Noticias para las empresas en cartera),
gráficos de ADRs, de tendencia de riesgo país y dólar MEP y, en el postmarket, las curvas de bonos (hard dollar,
Bopreales, tasa fija, CER y dólar linked, con el cierre anterior) y el spread por legislación, y los datos de mercado y de la cartera.

Horarios (lunes a viernes, hora Argentina): el **premarket** se regenera cada 30 minutos entre las 8:00 y las 11:30 y el
**postmarket** cada 30 minutos entre las 18:00 y las 20:00. Fuera de esas franjas queda la última edición hasta el día siguiente
(desde el menú Carteras de la planilla se puede regenerar a mano).

Fuera de la rueda: desde el 7/12/2026 Nasdaq y NYSE Arca operan 23 horas (en hora argentina, con horario de invierno de EE.UU.:
after-hours 18:00–22:00, overnight 23:00–6:00 y premarket 6:00–11:30; BYMA opera acciones y CEDEARs de 10:30 a 18:00).
El disparador de precios toma cada 15 minutos, fuera de la rueda de Nueva York, una foto de los principales ADRs argentinos y
de los futuros del S&P 500 y del Nasdaq 100 (TradingView) y la guarda en la propiedad `FUERA_RUEDA`. El postmarket muestra el
after-hours y el premarket muestra la serie completa desde el cierre anterior (gráfico por sesión y tabla por ADR).

Calendario económico: Forex Factory (EE.UU., zona euro, China, Reino Unido y Japón; impacto alto y medio) más los eventos
locales que se carguen en la pestaña **Agenda** de la planilla (Fecha, Hora, Evento, Importancia), por ejemplo licitaciones
del Tesoro, datos del INDEC o reuniones del BCRA.

Dos agregados opcionales, que se activan en Apps Script → ⚙ Configuración del proyecto → **Propiedades de la secuencia de comandos**:
- `ANTHROPIC_API_KEY`: la portada la redacta Claude a partir de los datos y titulares del informe (sin datos de clientes).
  Sin la clave, la portada se arma con reglas fijas.
- `TELEGRAM_CANALES`: canales públicos de Telegram que se leen sin clave para "Lo que se dice en redes"
  (por defecto `finanzasargy`; lista separada por comas).
- `X_BEARER_TOKEN`: suma la sección "Lo que se dice en X" con los posteos más relevantes de las cuentas seguidas
  (requiere acceso a la API de X, que es pago). Las cuentas se cambian con la propiedad `X_CUENTAS`
  (lista separada por comas, por ejemplo `BCRAoficial,LuisCaputoAR,WSJmarkets`).

## Futuros de dólar (hoja "Futuros")

Nasini informa los futuros (por ejemplo `DLR062027`) con cantidad pero sin precio ni precio de compra. La página los
muestra en el grupo "Futuros" de cada cuenta con el precio de ROFEX de TradingView (`MATBAROFEX:DLR{mes}{año}`),
el resultado `(precio − entrada) × cantidad × US$ 1.000`, la tasa implícita de hoy contra el mayorista y el vencimiento.
Los futuros no suman al importe de la cartera ni al P&L de la cuenta: no tienen valor de capital y el resultado se
liquida por diferencias diarias.

Los datos de cada posición se cargan a mano en la hoja "Futuros" de la planilla (se crea sola), una fila por cuenta y
contrato: `Cuenta`, `Contrato`, `Precio de entrada`, `Fecha de entrada (opcional)`, `Estrategia`, `Nota`. Con la fecha
de entrada se calcula también la tasa implícita al entrar (contra el mayorista de ese día).
Con precio y fecha de entrada, debajo del grupo aparecen dos filas: la cobertura (los dólares que cubre el futuro,
valuados al mayorista del día de entrada y de hoy) y el neto futuro + cobertura. Supone que la posición cubre dólares
propios por el mismo monto.

## Posiciones y movimientos de Nasini (automático)
No depende de ninguna computadora prendida: a las 18:00 la planilla le pide a GitHub que corra el robot
(`.github/workflows/nasini.yml`), baja el resultado a Drive y lo carga. La Mac queda de respaldo (18:45, solo si el archivo
del día no llegó).

Configuración, una sola vez:
1. En GitHub → el repositorio → Settings → Secrets and variables → Actions → **New repository secret**: `NASINI_USUARIO` y
   `NASINI_CLAVE` (el usuario y la contraseña de Nasini).
2. En GitHub → foto de perfil → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new
   token: dueño de recursos *Longo-Finance*, solo el repositorio *Longo-Finance*, permiso **Actions: Read and write**.
3. En la planilla: **Carteras → Conectar el robot de GitHub** y pegar el token. Para probar: **Carteras → Correr el robot de
   Nasini ahora (GitHub)**.

Los datos de los clientes no se guardan en el repositorio ni en el registro de la corrida: el resultado queda como artefacto
privado (un día como máximo) y la planilla lo borra apenas lo baja. Si GitHub rechaza el token o la corrida no puede leer
Nasini, queda un aviso en Alertas.
```
18:00  Apps Script → dispara el robot en GitHub (nasini-auto, solo lectura): posición y movimientos de cada cuenta
c/15'  Apps Script → baja el resultado a Drive: "Nasini automático/nasini_AAAAMMDD.json" (borra los de más de 7 días)
       → si hay un archivo nuevo, lo aplica una vez
18:45  Mac, de respaldo: solo si el archivo del día no está
```
La carpeta "Nasini automático" va dentro de "Longo Finance - Equipo" (también guarda `mensual/AAAA-MM/`, los datos del
informe mensual). Se puede mover dentro de Drive sin tocar nada: la planilla la sigue por su identificador.
Qué hace la carga (`CargaNasini.gs`), solo en las cuentas cuyo control dio bien (lo leído suma el "Total general" de Nasini):
cantidades, precios Nasini, efectivo, cauciones y cheques pasan a ser los de Nasini; se agregan especies y cheques nuevos y se
borran los cheques ya cobrados; las compras y ventas del día entran a Movimientos para el precio promedio y la fecha de compra,
y después se sacan las filas con fecha hasta la del archivo (ya están incluidas en lo que informa Nasini). La fecha de tenencias
(Config B7) se mueve solo si se cargaron todas las cuentas. Todos los movimientos quedan en la pestaña **Movimientos Nasini** y el
total de cada cuenta por día en **Patrimonio Nasini**. Antes de escribir guarda respaldos ocultos (los de las últimas 3 cargas).
Si una cuenta no pasa el control, o si un día hábil a las 19:30 no llegó el archivo, deja un aviso en Alertas.

Ya no hace falta cargar movimientos a mano. Si igual se carga alguno en Movimientos, se borra solo cuando llega el archivo de
Nasini que lo incluye. **Carteras → Cargar posiciones de Nasini ahora** vuelve a aplicar el último archivo.

**Al publicar esta función por primera vez** la planilla necesita un permiso nuevo (leer Google Drive). Hasta que se acepte,
los disparadores no corren (tampoco los precios): apenas se publique, abrir la planilla → **Carteras → Cargar posiciones de
Nasini ahora** → aceptar el permiso con la cuenta dueña de la planilla.

## Pedidos puntuales (generar un informe ya)

En `apps-script/Codigo.gs`, `PEDIDOS` tiene una clave por informe (`semanal`, `premarket`, `postmarket`, `oportunidades`). Al
cambiar su valor (por ejemplo, la fecha del pedido) y publicar, el disparador de precios lo genera una sola vez en menos de 15
minutos, sin pasar por el menú de la planilla. Si el semanal se vuelve a generar con el mismo cierre, reemplaza al anterior.

## Notas
- La planilla, los disparadores y los permisos de Google no se tocan con la publicación: solo cambia el código.
- Los disparadores se actualizan solos: si el código cambia horarios (constante `VERSION_DISPARADORES` en `Codigo.gs`),
  el disparador de precios los reinstala en menos de 15 minutos. **Carteras → Instalar automatizaciones** sigue disponible
  para la instalación inicial o para forzarlo.

## Portal de clientes
Cada cliente entra con un **link personal** a una página con su cartera en vivo y los informes premarket y postmarket,
recortados a sus tenencias. No ve datos de otras cuentas ni la planilla.

- `portal/web/` — la página (GitHub Pages): https://longo-finance.github.io/Longo-Finance/
- `portal/apps-script/` — proyecto de Apps Script aparte, "Portal clientes": corre con la cuenta del dueño y devuelve solo
  los datos de la cuenta del link.
- `apps-script/Portal.gs` — en la planilla, arma cada 15 minutos (y al generar un informe) la foto de cada cliente en la
  hoja oculta `Portal`. Los links y su estado están en la hoja `Clientes`.
- `.github/workflows/portal.yml` — publica las dos partes al subir cambios a `main`.

### Configuración del portal (una sola vez)
1. En https://script.google.com → **Nuevo proyecto**, nombre "Portal clientes". ⚙ Configuración del proyecto → copiar el
   **ID de la secuencia de comandos**.
2. GitHub → **Settings → Secrets and variables → Actions → Variables**:
   - `SCRIPT_ID_PORTAL`: el ID del paso 1.
   - `PLANILLA_ID`: el ID de la planilla "Carteras en vivo" (lo que está entre `/d/` y `/edit` en su dirección).
3. GitHub → **Settings → Pages** → *Source*: **GitHub Actions**.
4. GitHub → **Actions → Publicar portal de clientes → Run workflow** (sube el código del portal).
5. En el proyecto "Portal clientes": elegir la función `probar` y **Ejecutar**; aceptar los permisos.
6. **Implementar → Nueva implementación** → tipo **App web**, *Ejecutar como*: **Yo**, *Quién tiene acceso*:
   **Cualquier usuario**. El **ID de implementación** va en `portal/web/config.js` (o en la variable de GitHub
   `DEPLOYMENT_ID_PORTAL`, que tiene prioridad).
7. Volver a correr **Publicar portal de clientes** (la página ya sabe de dónde leer los datos).
8. En la planilla (recargarla): **Carteras → Portal de clientes: generar links**. Cada link queda en la hoja `Clientes`.

### Uso
- Para mandarle el acceso a un cliente: copiar su link de la hoja `Clientes`. Es personal: quien lo tenga ve esa cartera.
- Para cortarle el acceso: poner `No` en la columna *Activo* (tarda hasta un minuto). Para darle un link nuevo, borrar su
  código y su link y volver a usar la opción del menú.
- La columna *Cliente* es el nombre que ve el cliente en la página; se puede editar.
- Un cliente con varias cuentas (por ejemplo, 11200 y 11710): copiar el código de una de sus cuentas en la columna
  *Código* de las otras. Con ese único link ve "Todas las cuentas" (totales sumados y un resumen por cuenta) y puede
  abrir cada cuenta por separado. El link que tenía la otra cuenta deja de funcionar.
- Evolución del patrimonio: cada pasada del disparador de precios guarda el total de cada cuenta del día en la hoja oculta
  *Historial portal* (la última del día queda como cierre). El gráfico del portal empieza a mostrar datos desde el día en que
  se activó.
- Próximos cobros: salen del cronograma de Rava que la planilla guarda una vez por día para los bonos en cartera
  (los próximos tres pagos de cada uno), por la cantidad que tiene hoy cada cuenta.
- Ficha de cada activo: tocando una especie se abre su ficha con el precio, el gráfico del último año (en pesos o en dólares
  al MEP de cada día), los rendimientos a 1, 3, 6 y 12 meses, su posición (costo, resultado, aforo) y, en bonos, TIR, duration,
  vencimiento y próximos pagos. La historia sale de la descarga de históricos de Rava, que la planilla guarda una vez por día
  después del cierre en la hoja oculta *Precios portal*.
- Informes: la pestaña *Informes* lista los PDF mensuales, trimestrales y anuales de cada cuenta. Una vez por hora la planilla
  busca en Drive los PDF de la carpeta *Informes Mensuales Clientes* (y subcarpetas) y de *Nasini automático/periodos*, y los
  copia a la hoja oculta *Informes portal* (el proyecto del portal no tiene permiso de Drive). El nombre tiene que ser como
  los que arman los generadores: `Informe Noviembre 2026 - Cliente (cta 11054).pdf`, `Informe 4º trimestre 2026 - …`,
  `Informe anual 2026 - …`. Sin `(cta N)`, se asigna por el nombre del cliente solo si todas sus cuentas comparten link.
  Para no esperar la hora: correr `indexarInformesAhora` desde el editor de la planilla.
- Cuando haya dominio propio: agregar el archivo `portal/web/CNAME` con el dominio, configurarlo en Settings → Pages y
  cargar la propiedad del script `PORTAL_URL` en la planilla con la dirección nueva; los links viejos siguen funcionando.
