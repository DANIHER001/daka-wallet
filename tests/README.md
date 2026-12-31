# Laboratorio 3.1

Ejecutar desde la raíz con Node 24 y Python con Playwright y Chromium instalados.

```sh
node --test tests/*.test.mjs
python tests/ui.py
```

La suite de Node separa conciliación, lecturas paginadas y controlador de la vista con DOM simulado. El caso padre de integración agrupa siete subpruebas. La prueba de navegador usa rutas interceptadas para los archivos del laboratorio y sustituye configuración y cliente externo por datos locales. Un directorio existente como argumento opcional guarda las capturas fuera del repositorio.

La lectura solicita columnas numeric como texto, conteo exacto y páginas por ID. Las tarjetas avanzan de diez en diez después de conciliar todo. Las dos consultas no comparten una instantánea transaccional. Una inconsistencia invalida la vista completa hasta actualizar. La columna generada debtor_amount es numeric(16,2) y usa round(amount * debtor_percentage / 100, 2). BigInt valida el resultado sin sustituirlo. Verificar en entorno autorizado las proyecciones de PostgREST, los permisos y la consistencia entre sesiones.

Para usar otro Chromium instalado, indicar su ruta en CHROMIUM_PATH.

## Laboratorio 3.2

Desde la raíz, ejecutar también `python tests/ui_pair.py /tmp/evidencia-32`. El script intercepta la configuración y las dependencias externas. Genera seis capturas por tamaño y comprueba un reintento después de una respuesta perdida. Los controles de contraste CSS y DOM simulado no acreditan el renderizado real.

El registro usa daka_create_shared_expense_v2. El servidor decide la identidad, el saldo y la deuda. Una respuesta incierta conserva en localStorage el UUID y los argumentos completos por usuario y nido hasta su resolución. En un dispositivo compartido estos datos permanecen en el perfil del navegador. No limpiar el almacenamiento durante un reintento. Web Locks coordina pestañas donde esté disponible. La protección entre dispositivos para solicitudes con distintos UUID no está garantizada.

No ejecutar contra datos reales. Las pruebas con PostgREST, RLS, simultaneidad y doble sesión requieren un entorno autorizado.

## Laboratorio 3.3 · 14050

Desde la raíz, ejecutar toda la suite Node y las tres pruebas de navegador. Usar un directorio temporal para las capturas.

```sh
node --test tests/*.test.mjs
mkdir -p /tmp/daka33
python tests/ui.py /tmp/daka33
python tests/ui_pair.py /tmp/daka33
python tests/ui_transfer.py /tmp/daka33
```

Los tres guiones interceptan las rutas antes de abrir la página. No requieren cuentas ni conexión con Supabase. El último empieza después de un gasto compartido simulado. Comprueba abono, rechazo, liquidación, pérdida de respuesta, reintento y envío libre. El importe de la solicitud se representa como texto decimal. Se comprueba el saldo local en centavos antes de una intención nueva. La RPC decide el saldo efectivo y la deuda definitiva. Una respuesta incierta no se reenvía automáticamente. Cada reintento usa los seis argumentos originales, incluso si la última lectura ya muestra el gasto liquidado.

Las solicitudes pendientes de transferencia se guardan por nido y emisor en el perfil local hasta su resolución. Con Web Locks se comparte el bloqueo de pestañas con el alta de gastos comunes. Esto no coordina equipos distintos. Las lecturas por páginas no son una instantánea transaccional. Comprobar en un entorno autorizado las políticas de acceso, los contratos efectivos, la concurrencia y el comportamiento de PostgREST con saldos grandes. No borrar el almacenamiento mientras exista una operación incierta.

### 3.3.1 · Precisión y presentación

Ejecutar con Node 24 y Playwright en Chromium aislado. Desde la raíz de 14051 ejecutar
`node --test tests/*.test.mjs` y después cada script ui.py, ui_pair.py, ui_transfer.py y ui_precision.py
con Python y un directorio de salida externo. Para reproducir la anomalía, desde una copia
separada de 14050 ejecutar `python /ruta/14051/tests/ui_precision.py /tmp/control14050 14050`.
Ese modo exige observar el fallo histórico. El simulador conserva únicamente las filas y el saldo
ficticios en sessionStorage para la recarga. Probar coma, punto y ambos órdenes, sin miles.
Revisar en las capturas el selector, el identificador y el saldo pendiente, las etiquetas de alcancías
y la fecha colombiana fuera de foco. Durante la edición se usa el calendario nativo del dispositivo.

### 3.4.1-A · Laboratorio 14053

Desde la raíz, ejecutar `node --test tests/*.test.mjs`. Los archivos recovery*.test.mjs
cubren la interpretación de solicitudes guardadas en 14052, los contratos estrictos de
edición, eliminación, creación de alcancía, aporte y retiro, y el controlador con DOM simulado.
Con Chromium instalado, ejecutar `python tests/ui_recovery.py /tmp/daka-recovery`.
Solo se usan identificadores sintéticos, referencias del navegador de prueba y RPC simuladas.
Las lecturas de saldo e historial al iniciar sesión no cuentan como escrituras.

Una referencia no verificable debe conservarse. Verificar que el reintento y las nuevas
operaciones estén bloqueados y que no haya envíos automáticos. En una pérdida de respuesta,
comparar los argumentos y UUID de ambos intentos. No borrar referencias de usuarios.
Validar el formato y contexto local no autentica el contenido de localStorage. El servidor
conserva la responsabilidad de autorizar y conciliar la operación.
