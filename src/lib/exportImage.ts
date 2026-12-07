import { toPng } from 'html-to-image'

// Gera um PNG de um bloco da página e abre a partilha do telemóvel (WhatsApp…); no computador descarrega.
// Elementos com a classe "no-export" (botões, caixas de notas, links) ficam de fora da imagem;
// durante a captura o bloco recebe a classe "exporting" (mostra o que só existe na imagem, ex: texto das notas).
export async function shareElementAsImage(el: HTMLElement, fileName: string, title: string): Promise<string | null> {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--card').trim() || '#ffffff'
  el.classList.add('exporting')
  let url: string
  try {
    url = await toPng(el, {
      pixelRatio: 2, backgroundColor: bg, cacheBust: true,
      filter: (n) => !(n instanceof HTMLElement && n.classList.contains('no-export')),
    })
  } finally {
    el.classList.remove('exporting')
  }
  const name = fileName.replace(/[^\w.-]+/g, '-')
  const blob = await (await fetch(url)).blob()
  const file = new File([blob], name, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title })
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) throw e
    }
    return null
  }
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  return 'Imagem descarregada — anexa-a no WhatsApp.'
}
