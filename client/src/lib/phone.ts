/** A phone number the way people read it in the country (the page's own market), not the way it is dialled from abroad. */
export const localPhone = (p: string) =>
  p.replace(/^\+972/, "0").replace(/^\+39\s?/, "").replace(/^(05\d)(\d{3})(\d{4})$/, "$1-$2-$3").replace(/^(3\d{2})(\d{3})(\d{3,4})$/, "$1 $2 $3");
