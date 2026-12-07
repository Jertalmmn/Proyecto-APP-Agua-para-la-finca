# Proyecto-APP-Agua-para-la-finca

## Ejecutar en desarrollo

Ejecuta `dotnet run` desde la carpeta del proyecto. En el entorno `Development` se crean, si aún no existen, estas cuentas de prueba:

| Usuario | Contraseña inicial |
| --- | --- |
| `admin` | `admin` |
| `usuario1` | `usuario1` |
| `usuario2` | `usuario2` |
| `usuario3` | `usuario3` |

Estas credenciales son únicamente para desarrollo y pruebas. Al crear estas cuentas, Desarrollo agrega un caso demostrativo distinto a cada historial; no se crean ejemplos en Producción. Los hashes se generan con PBKDF2 y las contraseñas no se guardan en texto plano. El administrador puede crear usuarios, cambiar contraseñas y suspender o reactivar cuentas; las cuentas creadas desde la aplicación requieren una contraseña de al menos 8 caracteres.

## Casos y almacenamiento

En desarrollo, los casos se guardan en SQLite en `App_Data/cases.db` de manera predeterminada. Si Neon CLI crea un `.env.local` con `DATABASE_URL`, la aplicación usa esa conexión PostgreSQL cuando no se ha configurado otro proveedor; también se puede elegir PostgreSQL con `Storage__Provider=PostgreSQL` y `ConnectionStrings__Postgres`. El `.env.local` se excluye de Git y del contexto de Docker. Para otros entornos configura un connection string Npgsql en `ConnectionStrings__Postgres`; Render no lee el archivo local y requiere que lo agregues manualmente como secreto. En Production se exige PostgreSQL y la aplicación termina el inicio con instrucciones claras si falta el proveedor o la conexión; no usa SQLite como fallback.

Cada cuenta tiene un historial privado. El propietario y el administrador pueden editar, eliminar y compartir casos con cuentas individuales; los destinatarios solo pueden consultarlos. Los datos anteriores a la introducción de cuentas en una base SQLite se asignan al administrador por la migración existente.

## Render Free con PostgreSQL externo

El Blueprint (`render.yaml`) crea un servicio web Docker Free, escucha en `0.0.0.0:10000` y no crea discos ni bases de datos de Render de pago. La base PostgreSQL debe ser una instancia externa gratuita que tú crees y mantengas. El plan gratis y sus cuotas cambian: consulta las condiciones vigentes del proveedor, incluidos límites de almacenamiento/conexiones, pausas, expiración y copias de seguridad. No se garantiza que un tier gratuito mantenga la base activa ni que los datos sean duraderos; conserva exportaciones de respaldo.

### Crear una base y desplegar con Blueprint

1. Crea un proyecto PostgreSQL en un proveedor externo con tier gratuito (por ejemplo, [Neon](https://neon.tech/) si su plan vigente te sirve). Crea una base y un usuario dedicados a esta app. En el panel del proveedor busca los detalles de conexión y selecciona el formato **.NET / Npgsql**. Usa el host público y SSL que indique el proveedor; Render no puede usar la red privada de otro proveedor.
2. Copia el connection string completo de Npgsql en un gestor seguro temporal. Debe ser formato Npgsql, por ejemplo `Host=host;Port=5432;Database=dbname;Username=user;Password=secret;SSL Mode=Require`. No copies una URL `postgres://...` salvo que el proveedor la muestre explícitamente en formato Npgsql. No pongas la contraseña en el repositorio, en un issue ni en este archivo.
3. Publica el código y `render.yaml` en GitHub. En Render elige **New > Blueprint**, conecta el repositorio y selecciona la rama `main`. Revisa que el recurso mostrado sea solo el servicio web **Free**, sin disco y sin recurso de base de datos de Render.
4. Durante la configuración inicial del Blueprint, Render solicitará `ConnectionStrings__Postgres` porque está declarado con `sync: false`. Pega el connection string Npgsql allí y guárdalo como variable secreta. Si Render no solicita el valor, abre el servicio en **Environment**, añade `ConnectionStrings__Postgres` y márcalo como secreto antes de continuar.
5. Confirma `Storage__Provider=PostgreSQL`, `ASPNETCORE_ENVIRONMENT=Production`, `ASPNETCORE_URLS=http://+:10000` y el nombre `Authentication__Username=admin`. El Blueprint genera `Authentication__Password`; consulta el valor en el Dashboard y guárdalo en un gestor de contraseñas. No lo compartas ni lo añadas a Git. La app solo usa esas credenciales para crear un administrador si todavía no existe.
6. Despliega el servicio. Revisa los logs y confirma que la aplicación inició y que `/` responde. Entra con el usuario y contraseña del paso anterior. La interfaz actual no permite cambiar la contraseña del administrador; consérvala en un gestor de contraseñas. Cambiar la variable en Render no actualiza la contraseña ya guardada en la base.
7. Conserva el proveedor PostgreSQL y la variable secreta al cambiar o volver a desplegar el servicio. Una instancia gratuita puede pausarse, alcanzar sus límites o dejar de estar disponible; revisa periódicamente el panel y guarda respaldos exportados fuera del servicio web.

Render puede pausar servicios web Free inactivos y el primer acceso posterior puede tardar en despertar. El sistema de archivos del servicio web es efímero: no se guardan casos allí. Las condiciones del proveedor PostgreSQL externo son independientes de Render y pueden imponer pausas, límites o políticas de retención. Consulta las páginas vigentes de [Render pricing](https://render.com/pricing), [Render Blueprints](https://render.com/docs/infrastructure-as-code) y del proveedor elegido.

### Servicio manual existente: corregir el error del administrador

El error `No active admin exists. Configure production admin credentials before startup.` significa que el proceso inició sin un usuario administrador activo y sin las credenciales de bootstrap. Para corregirlo en el servicio que ya existe, abre su página en Render, entra a **Environment**, añade `Authentication__Username` (por ejemplo `admin`) y `Authentication__Password` (una contraseña larga, aleatoria y privada), guarda los cambios y redeploya. Los nombres de variables distinguen mayúsculas/minúsculas en Linux; no uses `admin/admin`. El inicio crea esa cuenta solo si todavía no existe. Cambiar estas variables más tarde no cambia la contraseña guardada en la base.

El servicio manual debe usar el mismo almacenamiento que ya contiene sus cuentas. Si despliegas esta versión de la app, Production requiere además `Storage__Provider=PostgreSQL` y `ConnectionStrings__Postgres`; configura la conexión secreta antes del redeploy. Si la app manual actual está en SQLite, no cambies a PostgreSQL esperando que los casos aparezcan: esa base no se copia automáticamente.

Si el servicio debe continuar en SQLite, conserva la versión/configuración anterior y agrega solo las dos variables `Authentication__Username` y `Authentication__Password` requeridas por esa versión. SQLite en un servicio Render Free vive en almacenamiento efímero y puede perder datos al reiniciar o desplegar. No agregues `Storage__DatabasePath=/var/data/cases.db` esperando persistencia gratuita: los discos persistentes de Render requieren un plan de pago.

### Migrar datos SQLite antiguos

La migración interna existente asigna casos de un esquema SQLite antiguo al administrador **dentro de esa misma base SQLite**. No copia archivos, usuarios, hashes ni casos desde SQLite hacia PostgreSQL. Si necesitas conservar un historial SQLite previo, haz una exportación/transformación/importación manual y verificada con la aplicación detenida o en modo de mantenimiento, preservando usuarios, hashes, propietarios y relaciones de `case_shares`. Respalda ambas bases antes de migrar y comprueba los conteos y el acceso de cada cuenta antes de cambiar tráfico. No elimines la base antigua hasta verificar la importación.
