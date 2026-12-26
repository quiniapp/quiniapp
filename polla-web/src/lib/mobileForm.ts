/**
 * Tamaños en celular (menos de 768px) para las cuentas corrientes; en desktop
 * no cambian nada.
 */

/** Campo de 44px con texto de 16px (iOS no hace zoom al tocarlo). */
export const MOBILE_FIELD = 'max-md:min-h-11 max-md:text-base';

/** Contenedor de un formulario: sus campos como `MOBILE_FIELD` y sus botones de 44px. */
export const MOBILE_TOUCH_FORM = [
  'max-md:[&_input]:min-h-11',
  'max-md:[&_input]:text-base',
  'max-md:[&_button:not([role=checkbox])]:min-h-11',
].join(' ');

/**
 * Casilla: el área que responde al toque pasa de 16px a 44px sin agrandarla
 * (15px: se miden desde adentro del borde de 1px).
 */
export const MOBILE_CHECKBOX = 'max-md:relative max-md:after:absolute max-md:after:-inset-[15px]';
