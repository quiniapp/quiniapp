/**
 * Clases para el contenedor de un formulario en celular (menos de 768px): campos
 * de 44px con texto de 16px (iOS no hace zoom) y botones y opciones de 44px.
 */
export const MOBILE_TOUCH_FORM = [
  'max-md:[&_input]:min-h-11',
  'max-md:[&_input]:text-base',
  'max-md:[&_button:not([role=radio])]:min-h-11',
  'max-md:[&_[role=radiogroup]_label]:flex',
  'max-md:[&_[role=radiogroup]_label]:min-h-11',
  'max-md:[&_[role=radiogroup]_label]:items-center',
].join(' ');
