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

## Despliegue

En `Production`, no se crean credenciales predeterminadas ni cuentas de prueba. Configura `Authentication__Username` y `Authentication__Password` mediante secretos del entorno para crear el administrador inicial, y sirve la aplicación exclusivamente por HTTPS. Configura `Storage__DatabasePath` para apuntar a un volumen persistente fuera de `wwwroot`.