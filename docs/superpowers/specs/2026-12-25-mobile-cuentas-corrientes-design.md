# Cuentas corrientes y exportación en celular (QuiniApp y Polla)

## Intención

En el celular, "Generar liquidación" de QuiniApp no se puede usar: el modal no
tiene alto máximo ni scroll y deja el título y los botones fuera de la pantalla.
Además hay que mejorar cómo se ven las cuentas corrientes, los modales que abren
sus botones y la exportación de los partes en las dos apps.

## Alcance

1. **Modales.** En celular ocupan toda la pantalla, con título y botones fijos y
   scroll solo en el contenido. Se resuelve en los componentes base de cada app
   (`web/src/components/ui/dialog.tsx`, `web/src/components/modals/custom-modal.tsx`,
   `polla-web/src/components/ui/dialog.tsx`). Las confirmaciones cortas siguen
   siendo un cuadro centrado.
2. **Generar liquidación (QuiniApp).** Una tarjeta por pasador con Reclamos,
   Cobros y Pagos editables, como en `GenerateEditionLiquidationDialog` de la
   Polla. "Liquidar" individual usa el mismo modal corregido.
3. **Cuentas corrientes.** Tarjetas compactas (nombre y total) con el detalle al
   tocar. En la Polla, tarjetas en las tablas de grupos que hoy no tienen versión
   de celular (`GroupEditionAccounts`, `GroupAccounts`). Acciones principales a la
   vista y el resto en "Más acciones".
4. **Exportación.** Se mantiene el ZIP. QuiniApp suma el selector PDF | Imagen
   que ya tiene la Polla. Las dos muestran el progreso mientras preparan los
   archivos y avisan si el ZIP se compartió o se descargó.

## Fuera de alcance

- **Enviar los archivos a un chat de WhatsApp: pendiente de decisión del
  usuario.** Según el comentario de `polla-web/src/lib/liquidationZip.ts`, Chrome
  en Android acepta hasta 10 archivos y 50 MB por envío (sin verificar en la
  documentación de Chromium). Opciones en consulta: tandas de 10 o un solo PDF.
- Cambios de API, base de datos o cálculos.
- Cambios visuales en escritorio.

## Restricciones

- Lo escrito en los campos no se pierde al cambiar de vista ni al girar el celular.
- La Polla conserva lo que ya hace: hasta 10 imágenes se comparten sueltas.
- Actualizar los CHANGELOG de cada workspace que se toque.

## Enfoques

- **Elegido: arreglar los modales base y usar tarjetas en celular.** Corrige
  todos los modales a la vez y sigue el patrón que ya usa la Polla.
- **Solo agregar scroll al modal roto.** Más rápido, pero deja la tabla de 12
  columnas con scroll horizontal y los demás modales igual.
- **Pantallas aparte para celular.** Más libertad, pero duplica la lógica.

## Entregas

1. Modales, generar liquidación y cuentas corrientes.
2. Exportación.

## Verificación

Tests, lint y build de las dos apps; Playwright a 360 y 390 px de ancho, y una
pasada en escritorio para confirmar que no cambió.
