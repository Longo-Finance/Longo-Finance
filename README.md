# Longo Finance · Gestión de carteras

Página web de carteras (Portfolio, Alertas e Informes) servida por Google Apps Script sobre la planilla
"Carteras en vivo". Cada cambio que se sube a `main` dentro de `apps-script/` se publica solo en la misma
implementación, así que el link no cambia.

## Estructura
- `apps-script/Codigo.gs` — precios (Rava), alertas de cheques, informes premarket, postmarket y semanal, y datos para la página.
- `apps-script/Index.html` — la página.
- `apps-script/CargaNasini.gs` — carga de un Resumen de Posiciones de Nasini (cantidades, efectivo, cauciones, cheques).
- `tools/nasini_carga.py` — arma esa carga a partir de los PDF de Nasini (ver "Carga automática de resúmenes Nasini").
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

## Carga automática de resúmenes Nasini
1. Bajar del portal de Nasini el **resumen completo** (PDF) de cada cuenta y dejarlo en la carpeta de Drive **Resúmenes Nasini**
   (al lado de la planilla).
2. Una tarea programada de Claude (lunes a viernes, 13:43 y 19:43) busca los PDF nuevos, corre `tools/nasini_carga.py` contra la
   planilla exportada, publica la carga en `main` y avisa con un resumen de lo que cambia. Los pasos están en `tools/TAREA_NASINI.md`.
3. La planilla la aplica sola en el siguiente ciclo del disparador de precios (o desde Carteras → Cargar resumen Nasini).

Qué hace la carga (solo en las cuentas del resumen): cantidades, precios Nasini, efectivo y cauciones pasan a ser los de Nasini; se
agregan especies y cheques nuevos; se borran los cheques ya cobrados; se sacan de Movimientos las filas con fecha hasta la del
resumen (ya incluidas) y el PPC que venía de Movimientos queda como PPC base. Antes guarda respaldos ocultos.
Entre un resumen y otro, las operaciones se pueden seguir cargando a mano en Movimientos.

A mano, desde una terminal con el repositorio:
```bash
python3 tools/nasini_carga.py --planilla carteras.xlsx resumen_11200.pdf resumen_11287.pdf
```

## Notas
- La planilla, los disparadores y los permisos de Google no se tocan con la publicación: solo cambia el código.
- Los disparadores se actualizan solos: si el código cambia horarios (constante `VERSION_DISPARADORES` en `Codigo.gs`),
  el disparador de precios los reinstala en menos de 15 minutos. **Carteras → Instalar automatizaciones** sigue disponible
  para la instalación inicial o para forzarlo.
