# Cuentas corrientes y exportación en celular: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que las cuentas corrientes, sus modales y la exportación de partes se puedan usar bien en el celular en QuiniApp y la Polla.

**Architecture:** Los componentes base de diálogo de cada app ganan un modo de pantalla completa para celular. Las tablas anchas pasan a tarjetas debajo de 768 px. La exportación sigue en ZIP; QuiniApp suma imagen, y los PDF que hoy se mandan a imprimir se comparten o descargan en el celular.

**Tech Stack:** React 19, Tailwind 3.4, Radix Dialog, TanStack Query 5, jsPDF, fflate, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-25-mobile-cuentas-corrientes-design.md`

## Global Constraints

- "Celular" es menos de 768 px: `max-md:` / `md:` / `useIsMobile()`. Escritorio no cambia de aspecto.
- Sin dependencias nuevas y sin cambios de API, base de datos ni cálculos.
- El envío directo a un chat de WhatsApp queda afuera: no agregar botones ni textos sobre eso.
- La Polla sigue compartiendo sueltas hasta 10 imágenes (`shouldZipImages`).
- Consultar Context7 antes de usar una API de librería que el archivo todavía no use.
- Actualizar `web/CHANGELOG.md` y `polla-web/CHANGELOG.md` en la tarea que hace el cambio.
- Los commits terminan con `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. No hacer push.
- Vitest corre sin DOM: la lógica va en funciones puras con test; lo visual se verifica con Playwright (Tarea 8).

## Review Focus

1. Día sin cuentas: "Generar liquidación" hoy lee `data[0].date` y se rompe con una lista vacía. Tiene que mostrar "No hay cuentas para liquidar" y el botón deshabilitado (Tarea 2).
2. Doble toque en "Generar liquidaciones": un solo envío (Tarea 2).
3. La API responde con fallos parciales (`failed`): no decir "Calculado correctamente" (Tarea 2).
4. Girar el celular o abrir el teclado con montos escritos: no se pierden (Tareas 2 y 8).
5. Cancelar el menú de compartir: no mostrar éxito y dejar el diálogo abierto (Tareas 6 y 7).

## Decisiones tomadas en el plan

- En la Polla, tocar la tarjeta de un pasador sigue abriendo sus movimientos, que es la acción más usada. La tarjeta se compacta, pero no suma un paso para desplegar.
- "Más acciones" es un botón que despliega los demás en el lugar; no un menú flotante.

---

## Entrega 1: modales y cuentas corrientes

### Task 1: Modal de pantalla completa en QuiniApp

**Files:**
- Modify: `web/src/components/ui/dialog.tsx`, `web/src/components/modals/custom-modal.tsx`, `web/CHANGELOG.md`

**Interfaces:**
- Produces: `DialogContent` con `mobileFull?: boolean`; `DialogBody` (div con `min-h-0 flex-1 overflow-y-auto`); `Modal` con `mobileFull?: boolean` y `footer?: React.ReactNode`.

- [ ] **Step 1:** En `DialogContent`, sumar a las clases base `max-h-[calc(100dvh-2rem)] overflow-y-auto`, para que ningún modal quede fuera de la pantalla.
- [ ] **Step 2:** Con `mobileFull`, agregar después de `className`: `max-md:inset-0 max-md:h-dvh max-md:max-h-none max-md:w-full max-md:!max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:border-0 max-md:p-4 flex flex-col overflow-hidden`, más `max-md:pb-[max(1rem,env(safe-area-inset-bottom))]`.
- [ ] **Step 3:** En `Modal`, si hay `footer` o `mobileFull`: título `shrink-0` con `pr-8` (no lo tapa la X), hijos en `DialogBody` y `footer` en un `div` `shrink-0 border-t pt-3`. Sin esas props, el marcado queda como hoy.
- [ ] **Step 4:** `npm run lint -w web && npm run build -w web`. Esperado: sin errores.
- [ ] **Step 5:** Commit `feat(web): modales de pantalla completa en celular`.

### Task 2: "Generar liquidación" de QuiniApp en tarjetas

**Files:**
- Create: `web/src/lib/liquidationInputs.ts`, `web/src/__tests__/liquidation-inputs.test.ts`
- Modify: `web/src/components/modals/GenerateLiquitationModal.tsx`, `web/CHANGELOG.md`

**Interfaces:**
- Consumes: `Modal` con `mobileFull` y `footer` (Tarea 1).
- Produces: `type LiquidationInputKey = 'claims' | 'collections' | 'paid'`; `type RawLiquidationInputs = Record<string, Partial<Record<LiquidationInputKey, string>>>`; `buildLiquidationPayload(raw: RawLiquidationInputs): { payload: Map<string, editPayloadObject>; invalid: string[] }`.

- [ ] **Step 1: Test que falla**

```ts
it('manda solo lo que se tocó; vacío es 0', () => {
  const { payload, invalid } = buildLiquidationPayload({ a: { claims: '-50' }, b: { paid: '' } });
  expect([...payload]).toEqual([['a', { claims: -50 }], ['b', { paid: 0 }]]);
  expect(invalid).toEqual([]);
});
it('un monto que no es número marca la cuenta y no se manda', () => {
  const { payload, invalid } = buildLiquidationPayload({ a: { paid: '1-2' } });
  expect(invalid).toEqual(['a']);
  expect(payload.has('a')).toBe(false);
});
```

- [ ] **Step 2:** `npm test -w web -- liquidation-inputs`. Esperado: FAIL, el módulo no existe.
- [ ] **Step 3:** Implementar `buildLiquidationPayload` y correr de nuevo. Esperado: PASS.
- [ ] **Step 4:** En el modal, reemplazar los `defaultValue` por campos controlados sobre un `RawLiquidationInputs`, con el monto actual (`Math.floor`) como valor inicial. El estado vive en el modal, así girar la pantalla no lo pierde.
- [ ] **Step 5:** Debajo de 768 px, una tarjeta por cuenta: número y nombre, Total a la derecha, una línea `Pase · Aciertos · Subtotal · Saldo ant.` y los tres campos con etiqueta, de 44 px de alto y texto de 16 px (iOS hace zoom con menos). Desde 768 px, la tabla actual.
- [ ] **Step 6:** Pasar los botones a `footer`, con el Total general arriba. Usar `mobileFull` y dejar solo los anchos `md:` en `className`.
- [ ] **Step 7:** Botón deshabilitado con "Generando…" mientras `isPending`, y también sin cuentas. Lista vacía: "No hay cuentas para liquidar" (`data?.[0]?.date`). `onError`: `toast.error('No se pudieron generar las liquidaciones')`. Con `failed.length > 0`: `toast.error('No se pudieron actualizar N cuentas')`, sin toast de éxito y con el modal abierto.
- [ ] **Step 8:** `npm test -w web && npm run lint -w web && npm run build -w web`. Esperado: todo en verde.
- [ ] **Step 9:** Commit `feat(web): generar liquidación usable en celular`.

### Task 3: Cuenta corriente de QuiniApp

**Files:**
- Create: `web/src/components/more-actions.tsx`
- Modify: `web/src/features/current-account/index.tsx`, `web/src/features/current-account/current-account-table/index.tsx`, `web/src/components/modals/UserCurrentAccountModal.tsx`, `web/src/components/modals/PrintTotalsModal.tsx`, `PrintDailySummaryModal.tsx`, `PrintSubtotalsModal.tsx`, `web/src/features/current-account/dialogs/ExportLiquidationsDialog.tsx`, `web/CHANGELOG.md`

**Interfaces:**
- Produces: `MoreActions({ children }: { children: React.ReactNode })`. En celular, un botón "Más acciones" con `aria-expanded` que muestra u oculta los hijos; desde 768 px los muestra siempre, sin botón.

- [ ] **Step 1:** Crear `MoreActions` y ordenar la cabecera. A la vista: Generar Liquidación (si no es ADMIN), Exportar Liquidación y Actualizar. En "Más acciones": Diario, Cobros y Pagos, Resumen y Subtotales.
- [ ] **Step 2:** Tarjetas de la tabla: cerradas muestran `#número nombre`, Total y Liquidar; un botón con `aria-expanded` despliega los demás montos. El Total General pasa arriba de la lista, con el mismo despliegue. Pasar el corte de `sm` a `md`. Borrar el `console.log(role)`.
- [ ] **Step 3:** `UserCurrentAccountModal`: `mobileFull`, botones en `footer` (el envío usa `form="user-liquidation-form"`), campos en dos columnas en celular, y Tickets y Aciertos sin scroll propio debajo de 768 px.
- [ ] **Step 4:** `mobileFull` en `ExportLiquidationsDialog`. Los tres modales `Print*` siguen centrados, con sus botones a todo el ancho en celular.
- [ ] **Step 5:** `npm test -w web && npm run lint -w web && npm run build -w web`. Esperado: todo en verde.
- [ ] **Step 6:** Commit `feat(web): cuenta corriente compacta en celular`.

### Task 4: Modales y grupos de la Polla

**Files:**
- Create: `polla-web/src/components/MoreActions.tsx`
- Modify: `polla-web/src/components/ui/dialog.tsx`; en `polla-web/src/features/current-account/`: `edition/GenerateEditionLiquidationDialog.tsx`, `edition/GroupEditionAccounts.tsx`, `edition/EditionReportDialog.tsx`, `edition/MovementsDialog.tsx`, `edition/GroupMovementsDialog.tsx`, `edition/EditionAccountDetail.tsx`, `dialogs/ExportLiquidationsDialog.tsx`, `GroupAccounts.tsx`; `polla-web/CHANGELOG.md`

**Interfaces:**
- Produces: `DialogContent` con `mobileFull`, `DialogBody` y `MoreActions`, con los mismos nombres y comportamiento que en QuiniApp (Tareas 1 y 3).

- [ ] **Step 1:** Aplicar a `dialog.tsx` los pasos 1 y 2 de la Tarea 1 y crear `MoreActions`.
- [ ] **Step 2:** `mobileFull` en los diálogos de los archivos listados, salvo los de `sm:max-w-[440px]` o menos. Donde hoy scrollea todo el diálogo (`overflow-y-auto` en `DialogContent`), envolver el contenido en `DialogBody` para que el pie quede fijo.
- [ ] **Step 3:** Tarjetas debajo de 768 px, con la tabla actual desde ese ancho, en: diferencias de `GenerateEditionLiquidationDialog` (viejo y nuevo lado a lado), `LiquidateGroupsDialog` (con `PercentageInput` editable), `GroupEditionHistory` y `GroupAccountHistory`. Cada una conserva todas las columnas, el total general, los avisos y las acciones de su tabla. Los `id` de los campos no se repiten entre tarjeta y tabla: elegir una con `useMediaQuery('(max-width: 767px)')`.
- [ ] **Step 4:** `EditionAccountDetail`: "Exportar liquidación" a la vista y los otros reportes en `MoreActions`. Tarjeta compacta: nombre y Debe arriba, y una línea `Pase · Subtotal · Cobros · Pagos`; tocarla abre los movimientos.
- [ ] **Step 5:** `npm test -w polla-web && npm run typecheck -w polla-web && npm run lint -w polla-web && npm run build -w polla-web`. Esperado: todo en verde.
- [ ] **Step 6:** Commit `feat(polla-web): cuentas corrientes y modales en celular`.

## Entrega 2: exportación

### Task 5: Diario, subtotales, resumen y cobros en el celular

Hoy `openPDFPrintDialog` imprime desde un iframe oculto, que en el celular no es confiable.

**Files:**
- Create: `web/src/functions/isMobileDevice.ts`
- Modify: `web/src/functions/pdf-shared.ts`, `web/src/features/current-account/handlers/exportLiquidacion.ts`, `polla-web/src/functions/current-account/pdf-shared.ts`, los dos CHANGELOG
- Test: `web/src/__tests__/pdf-delivery.test.ts`, `polla-web/src/__tests__/current-account/pdf-delivery.test.ts`

**Interfaces:**
- Consumes: `shareFiles(files: File[]): Promise<ShareResult>` y `downloadFiles(files: File[]): void`, que ya existen en cada app.
- Produces: `openPDFPrintDialog(doc, filename): Promise<void>`; `isMobileDevice(): boolean` en web.

- [ ] **Step 1: Test que falla**, igual en las dos apps, con `vi.mock` de `shareFiles` e `isMobileDevice`: en celular se llama a `shareFiles` con un `File` de tipo `application/pdf` y nombre terminado en `.pdf` (una sola vez la extensión); si devuelve `'blocked'` se llama a `downloadFiles`; si devuelve `'cancelled'` no se descarga nada.
- [ ] **Step 2:** Correrlo. Esperado: FAIL, hoy intenta crear un iframe.
- [ ] **Step 3:** Implementarlo; en escritorio queda el iframe actual. Agregar `await` en los llamadores para que "Exportando…" dure hasta la entrega.
- [ ] **Step 4:** Correr tests, lint y build de las dos apps. Esperado: todo en verde.
- [ ] **Step 5:** Commit `fix(web,polla-web): los partes en PDF se comparten en el celular`.

### Task 6: Imagen y progreso en QuiniApp

**Files:**
- Create: `web/src/lib/liquidationImageLines.ts`, `web/src/functions/liquidationImage.ts`, `web/src/__tests__/liquidation-image.test.ts`
- Modify: `web/src/features/current-account/handlers/exportLiquidacion.ts`, `web/src/features/current-account/dialogs/ExportLiquidationsDialog.tsx`, `web/src/features/current-account/index.tsx`, `web/src/lib/liquidationZip.ts`, `web/CHANGELOG.md`

**Interfaces:**
- Produces: `type LiquidationFormat = 'pdf' | 'image'`; `cashierSlipImagePages(p: { account: ICurrentAccountEntityFront; bets: IBetEntityFront[] }): ImageLine[][]`; `renderLiquidationImage(lines: ImageLine[]): Promise<Blob>` (copia del de la Polla, con el mismo `ImageLine`); `exportLiquidacion(queryClient, accounts, date, groups, { format, onProgress }: { format: LiquidationFormat; onProgress?: (done: number, total: number) => void }): Promise<boolean>`.

- [ ] **Step 1: Tests que fallan** para `cashierSlipImagePages`: incluye los mismos montos que `buildUserSlipPDF`; `total: 100` da la fila `Debe` y `total: -100` da `Cobra` con valor `100`; sin aciertos hay una página sin sección Aciertos; con 45 aciertos hay 3 páginas (20 en la primera, 20 por página siguiente), cada una empieza con número y nombre, y entre todas están los 45.
- [ ] **Step 2:** `npm test -w web -- liquidation-image`. Esperado: FAIL.
- [ ] **Step 3:** Implementar las dos funciones. Correr. Esperado: PASS.
- [ ] **Step 4:** En `exportLiquidacion`, con `image` el archivo termina en `.png`, y en ` (2).png` desde la segunda página. En `zipFiles`, los `.png` van con `level: 0`. Llamar a `onProgress` y a `yieldToMain()` después de cada pasador.
- [ ] **Step 5:** En el diálogo, selector `Formato: PDF | Imagen` (PDF por defecto), botón `Exportar 3 imágenes` / `Exportar 3 PDFs`, y mientras exporta `Preparando 3 de 23…`.
- [ ] **Step 6:** Toasts según el resultado: `ZIP compartido` o `ZIP descargado: buscalo en Descargas`. Al cancelar, ninguno, y el diálogo queda abierto.
- [ ] **Step 7:** `npm test -w web && npm run lint -w web && npm run build -w web && npm run check:bundle -w web`. Esperado: todo en verde.
- [ ] **Step 8:** Commit `feat(web): exportar liquidaciones como imagen y con progreso`.

### Task 7: Progreso y resultado en la Polla

**Files:**
- Modify: `polla-web/src/functions/printPdf.ts`, `polla-web/src/functions/current-account/liquidationDelivery.ts`, `liquidationSlipPDF.ts`, `groupLiquidationPDF.ts`, `polla-web/src/features/current-account/dialogs/LiquidationFormat.tsx` y los tres que usan `useLiquidationDelivery` (`EditionReportDialog.tsx`, `DailyHistoryView.tsx`, `GroupEditionAccounts.tsx`), `polla-web/CHANGELOG.md`
- Test: `polla-web/src/__tests__/current-account/liquidation-delivery.test.ts`

**Interfaces:**
- Produces: `shareFile(...): Promise<'shared' | 'downloaded' | 'cancelled'>`; `deliverLiquidation(...): Promise<'shared' | 'downloaded' | 'blocked' | 'cancelled'>` (reemplaza `'done'`); `onProgress?: (done: number, total: number) => void` en las funciones que preparan archivos; `useLiquidationDelivery()` suma `progress: { done: number; total: number } | null`.

- [ ] **Step 1: Tests que fallan** para `deliverLiquidation`: ZIP cancelado devuelve `'cancelled'` y no descarga; ZIP que no se puede compartir devuelve `'downloaded'`; 11 imágenes en celular van en ZIP; 10 van sueltas.
- [ ] **Step 2:** `npm test -w polla-web -- liquidation-delivery`. Esperado: FAIL.
- [ ] **Step 3:** Implementar los tipos nuevos y correr. Esperado: PASS.
- [ ] **Step 4:** Mostrar `Preparando 3 de 23…` en los tres llamadores. Los toasts salen de `useLiquidationDelivery`: `Liquidaciones compartidas` o `ZIP descargado: buscalo en Descargas`; sin duplicarlos en los llamadores.
- [ ] **Step 5:** Tests, typecheck, lint, build y `check:bundle` de polla-web. Esperado: todo en verde.
- [ ] **Step 6:** Commit `feat(polla-web): progreso y resultado al exportar`.

### Task 8: Verificación en navegador

- [ ] **Step 1:** Con la API y Supabase locales, Playwright a 360×740, 390×844 y 1440×900. En cada app: cuenta corriente, "Más acciones", generar liquidación, liquidar individual, grupos y exportar. Guardar las capturas en el scratchpad.
- [ ] **Step 2:** En celular, comprobar en cada modal que el título y el botón principal están dentro de la pantalla, que `document.documentElement.scrollWidth <= innerWidth` y que la última tarjeta se alcanza con scroll.
- [ ] **Step 3:** Escribir un monto, pasar a 740×360 y volver: el monto sigue. Con alto 400 (teclado abierto), el campo con foco se ve.
- [ ] **Step 4:** Exportar en PDF e imagen; abrir el ZIP y revisar nombres, carpetas y una imagen.
- [ ] **Step 5:** Comparar las capturas de 1440 px con las de `develop`: sin cambios de aspecto, salvo el selector de formato, los textos de progreso y los modales que antes no entraban en la pantalla.
- [ ] **Step 6:** Pendiente del usuario, en un Android y un iPhone reales: compartir el ZIP y un PDF. Playwright no prueba el menú de compartir.
