// Varios reportes legacy (Cubiertas, Combustible, AlertasDeStock.xls) se
// exportan con extensión .xls pero son en realidad HTML -- se parsean con
// DOMParser nativo, sin depender de ninguna librería. Cada reporte mapea
// sus propias columnas a partir de esto; lo único que se repetía igual
// en los dos era extraer la tabla cruda.
export function filasDeTablaHtml(html: string): { headers: string[]; rows: string[][] } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const table = doc.querySelector('table');
  if (!table) throw new Error('No se encontró ninguna tabla en el archivo.');
  const filas = [...table.querySelectorAll('tr')];
  if (filas.length < 2) throw new Error('La tabla no tiene datos.');
  const headers = [...filas[0].querySelectorAll('th,td')].map((x) => x.textContent?.trim() || '');
  const rows: string[][] = [];
  for (let i = 1; i < filas.length; i++) {
    const celdas = [...filas[i].querySelectorAll('td')].map((x) => x.textContent?.trim() || '');
    if (celdas.length === 0) continue;
    rows.push(celdas);
  }
  return { headers, rows };
}
