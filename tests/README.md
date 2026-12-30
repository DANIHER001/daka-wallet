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
