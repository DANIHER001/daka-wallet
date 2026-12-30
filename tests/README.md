# Laboratorio 3.1

Ejecutar desde la raíz con Node 24 y Python con Playwright y Chromium instalados.

```sh
node --test tests/*.test.mjs
python tests/ui.py
```

La suite de Node separa conciliación, lecturas paginadas y controlador de la vista con DOM simulado. El caso padre de integración agrupa siete subpruebas. La prueba de navegador usa rutas interceptadas para los archivos del laboratorio y sustituye configuración y cliente externo por datos locales. Un directorio existente como argumento opcional guarda las capturas fuera del repositorio.

La lectura solicita columnas numeric como texto, conteo exacto y páginas por ID. Las tarjetas avanzan de diez en diez después de conciliar todo. Las dos consultas no comparten una instantánea transaccional. Una inconsistencia invalida la vista completa hasta actualizar. La columna generada debtor_amount es numeric(16,2) y usa round(amount * debtor_percentage / 100, 2). BigInt valida el resultado sin sustituirlo. Verificar en entorno autorizado las proyecciones de PostgREST, los permisos y la consistencia entre sesiones.

Para usar otro Chromium instalado, indicar su ruta en CHROMIUM_PATH.
