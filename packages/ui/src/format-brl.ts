export const formatBRL = (amount: number, locale: string) =>
  new Intl.NumberFormat(locale, { style: "currency", currency: "BRL" }).format(
    amount / 100,
  );
