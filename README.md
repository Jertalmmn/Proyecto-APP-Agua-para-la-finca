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

Los casos se guardan en SQLite en el servidor y cada cuenta tiene un historial privado. El propietario y el administrador pueden editar, eliminar y compartir casos con cuentas individuales; los destinatarios solo pueden consultarlos. Los datos anteriores a la introducción de cuentas se asignan al administrador durante la migración inicial. La ruta predeterminada es `App_Data/cases.db` y se puede cambiar con `Storage__DatabasePath`. El host debe conservar y respaldar ese archivo en un volumen persistente fuera de `wwwroot` para no perder los casos.

## Despliegue en Render

En `Production` no se crean credenciales predeterminadas ni cuentas de prueba. Si no existe un administrador activo y faltan las credenciales de bootstrap, la app termina el inicio con un mensaje que indica las variables requeridas; nunca imprime sus valores.

### Nuevo servicio con Blueprint

El `render.yaml` de la raíz define un servicio Docker en `main`, enlazado a `0.0.0.0:10000`, con una contraseña de administrador generada por Render y un disco persistente de 1 GB montado en `/var/data`. El plan `starter` es de pago porque Render requiere un servicio de pago para adjuntar discos persistentes. La base queda en `/var/data/cases.db`, fuera de `wwwroot`; SQLite opera en una sola instancia.

Para crearlo, primero publica el archivo `render.yaml` en el repositorio. En Render, selecciona **New > Blueprint**, conecta este repositorio y la rama `main`, confirma `render.yaml` como Blueprint Path y revisa el plan antes de elegir **Deploy Blueprint**. Render aprovisiona `Authentication__Password` de forma aleatoria; consulta y guarda ese secreto desde el Dashboard. No uses `admin/admin` en Production.

El Blueprint nombra el servicio `cosecha-lluvia-finca`. Si ya tienes un servicio manual, no despliegues el Blueprint como un segundo servicio por accidente. Para adoptarlo, cambia `name` al nombre exacto del servicio existente y, desde el repositorio y la rama que contienen el Blueprint, ejecuta `render ea blueprints create --existing-resources adopt`. Este comando del CLI de Render está en acceso anticipado; revisa el plan de cambios (incluidos plan, disco y variables) antes de aprobarlo. Alternativamente, conserva el servicio manual y aplica las variables y el disco indicados abajo. Guía: [Render Blueprints](https://render.com/docs/infrastructure-as-code) y [adopción de recursos existentes](https://render.com/docs/infrastructure-as-code#adding-an-existing-resource).

### Servicio existente creado manualmente

Subir código no cambia las variables de entorno ni agrega un disco al servicio ya creado. En **Environment**, configura:

| Variable | Valor |
| --- | --- |
| `ASPNETCORE_ENVIRONMENT` | `Production` |
| `ASPNETCORE_URLS` | `http://+:10000` (Render usa `PORT=10000` por defecto; si cambias ese puerto, usa el mismo aquí) |
| `Authentication__Username` | `admin` o un nombre elegido |
| `Authentication__Password` | Secreto largo, aleatorio y privado, guardado en Render; no lo pongas en el repositorio |
| `Storage__DatabasePath` | `/var/data/cases.db` |

En la configuración **Disk** del servicio, adjunta un disco persistente (plan de pago), con mount path `/var/data` y al menos 1 GB. Guarda variables y disco y luego redeploy. No pongas la SQLite en `wwwroot` ni confíes en el sistema de archivos efímero. Si la instancia actual ya tiene una `App_Data/cases.db` con casos, respáldala y migra sus datos al disco persistente antes de cambiar la ruta; cambiar la variable por sí sola inicia otra base vacía.

`Authentication__Username` y `Authentication__Password` solo crean el administrador si aún no existe en la base. Cambiar esas variables después no restablece la contraseña almacenada. La interfaz actual no permite cambiar la contraseña del administrador, así que configura y conserva el secreto inicial de forma segura. Render termina HTTPS en su balanceador; el contenedor recibe HTTP en el puerto configurado.
