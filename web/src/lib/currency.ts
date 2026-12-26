/** Montos en pesos como en la cuenta corriente: `$ 11.720.048,00`, `-$ 845.210,00`. */
export const currency = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  maximumFractionDigits: 2,
});
