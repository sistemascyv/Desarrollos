// Imprime la copia ya renderizada en el DOM (ver CSS de impresión por
// clase en index.css) -- agrega la clase al body para que ese CSS
// oculte el resto de la pantalla, fuerza A4 sin márgenes, y la saca al
// terminar. Mismo mecanismo para Vale de Caja y Recibos.
export function imprimirDocumento(clase: string) {
  document.body.classList.add(clase);
  const estiloPagina = document.createElement('style');
  estiloPagina.textContent = '@media print { @page { size: A4 portrait; margin: 0; } }';
  document.head.appendChild(estiloPagina);
  setTimeout(() => {
    try {
      window.print();
    } finally {
      document.body.classList.remove(clase);
      document.head.removeChild(estiloPagina);
    }
  }, 50);
}
