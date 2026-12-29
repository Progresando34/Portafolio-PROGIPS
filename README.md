# PORTAFOLIOS PROGIPS

Aplicación web estática para administrar y publicar portafolios de Progresando en Salud. Utiliza HTML, CSS, JavaScript modular, Firebase Authentication y Cloud Firestore; no requiere framework ni proceso de compilación.

## Puesta en marcha

1. En Firebase habilita **Authentication → Email/Password** y crea el usuario que iniciará sesión.
2. Crea/habilita Cloud Firestore. En **Firebase Console → Firestore Database → Rules**, reemplaza todo el contenido de reglas por el archivo `firestore.rules` de este proyecto y pulsa **Publish**. Estas reglas no tienen fecha de vencimiento, permiten leer públicamente solo portafolios publicados por su enlace y bloquean la eliminación de portafolios desde la aplicación.
3. La configuración web del proyecto está en `js/firebase.js`. Sirve esta carpeta completa desde un servidor web HTTPS compatible con módulos ES; conserva `index.html`, `public.html`, `css/`, `js/` e `img/LOGOIPS.png`. No abras los HTML mediante `file://`.
4. Inicia sesión en `index.html` con el usuario creado en Firebase Authentication.

No se requiere crear colecciones ni documentos de usuarios manualmente. Firestore crea automáticamente `sites`, `portfolios`, `publicPortfolios` y sus subcolecciones de versiones cuando se guardan por primera vez. Las reglas autorizan la administración a cualquier usuario que haya iniciado sesión; las lecturas de portafolios publicados son públicas para permitir enlaces compartibles.

En la pantalla de acceso, **¿Olvidaste tu contraseña?** envía el correo de restablecimiento de Firebase al email ingresado. La sesión de Authentication se conserva localmente hasta que el usuario cierre sesión.

La configuración web de Firebase identifica el proyecto; las claves API web no son credenciales de servidor. No agregues claves privadas ni cuentas de servicio al sitio.

## Uso

- En **Sedes**, registra las sedes disponibles y asigna sus guías para el selector independiente. Al crear un portafolio integrado, ambas sedes vienen seleccionadas; **Incluir guía comercial** está activado por defecto y muestra el acceso a `opcion.html`. Desactiva la opción si no deseas mostrarlo.
- El enlace **Guía comercial por sede** del Resumen abre `opcion.html`, donde se puede elegir directamente Cúcuta u Ocaña.
- Ese enlace tiene un botón para copiar su URL. Desde un enlace público con guía, se puede alternar entre la guía de la sede y el portafolio; las guías abiertas desde el portafolio muestran el acceso de regreso.
- Las guías de Cúcuta y Ocaña muestran al inicio el aviso institucional de autorretención, igual que `opcion.html`.
- Crea un portafolio y define sede, categoría, año y color. El logotipo institucional `img/LOGOIPS.png` se muestra automáticamente en las tarjetas y en cada página pública.
- Agrega secciones desde el editor por pestañas; asigna un nombre y un icono médico. El selector muestra iconos de salud, diagnóstico, radiografía, ecografía y capacitaciones.
- Los servicios y sus adicionales tienen tarifas separadas para Cúcuta y Ocaña, con las columnas tarifarias configuradas para cada portafolio. El editor ofrece un botón independiente para añadir precios en cada sede. Las listas admiten componentes y subcomponentes anidados; los precios vacíos se mantienen vacíos y `N/A` indica que una tarifa no aplica.
- **Guardar borrador** conserva la edición sin cambiar el portafolio público ni crear una versión. **Publicar versión** crea una instantánea independiente, actualiza el portafolio público y muestra el resumen de diferencias frente a la publicación anterior.
- La campana de **Actividad global** muestra en tiempo real los borradores, publicaciones y cambios de sedes de todos los usuarios autenticados, junto con quién realizó el cambio y su resumen. Requiere desplegar `firestore.rules`, que permite a usuarios autenticados leer y agregar esos registros.
- El enlace estable tiene formato `public.html?slug=...`; no incorpora token temporal ni fecha de caducidad. Se mantiene mientras el proyecto, la publicación y el alojamiento permanezcan activos.
- Para abrirlo, selecciona el portafolio publicado y usa **Ver página pública** o **Copiar enlace**; también aparece en su pestaña **Información general**. Cada portafolio tiene su propio enlace; no hay un directorio público que enumere todos.
- Si un enlace antiguo indica que la publicación no existe, abre el portafolio y vuelve a pulsar **Publicar versión**. Se creará/actualizará `publicPortfolios/{slug}` sin cambiar el enlace permanente.
- Cada servicio y adicional puede incluirse o excluirse individualmente del ajuste IPC. La primera pulsación muestra los valores anterior/nuevo y la segunda aplica el cálculo al borrador. Los campos vacíos, `N/A` y los elementos excluidos se omiten. Al publicar, se muestra en el portafolio el porcentaje y período aplicado.
- Restaurar una versión recupera el contenido, color, tarifas y ajustes IPC guardados; publica una copia nueva sin eliminar versiones anteriores.
- En la página pública, el enlace abre directamente el portafolio y presenta un botón destacado **Consultar guía comercial** que lleva al selector de sedes `opcion.html`, conservando un enlace de regreso al portafolio. Las secciones usan encabezados verdes y muestran una tabla de precios por sede; cada precio tiene su propio botón **Agregar Cúcuta** o **Agregar Ocaña**, que incorpora solo esa sede a la calculadora. El botón **i** muestra las observaciones y horarios al pasar el cursor o al enfocarlo. Los componentes y subcomponentes se muestran anidados; los adicionales permanecen dentro del servicio principal, destacados y con sus tarifas y acciones independientes.

## Datos y seguridad

- `portfolios/{id}`: borrador y metadatos de administración; requiere sesión iniciada.
- `portfolios/{id}/versions/{versionId}`: instantáneas de publicación, inmutables desde el cliente.
- `activity/{activityId}`: registro global de guardados y publicaciones, visible para usuarios autenticados e inmutable desde el cliente.
- `sites/{id}`: opciones de sedes y su `guideFile` (`cucuta.html` u `ocana.html`); requiere sesión iniciada.
- `publicPortfolios/{slug}`: únicamente la versión publicada; lectura pública por identificador, sin permitir listar portafolios.

Las reglas de Firestore son obligatorias: el frontend por sí solo no protege los datos. Mantén Firebase Authentication habilitado y las reglas desplegadas.

