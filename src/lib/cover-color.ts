import { useEffect, useState } from "react";

/** Cor da capa para usar em --color-accent. undefined enquanto calcula; null quando vale a cor do app. */
export function useCoverColor(cover: string | null) {
  const [color, setColor] = useState<string | null | undefined>(cover ? undefined : null);
  useEffect(() => {
    if (cover) coverColor(cover).then(setColor, () => setColor(null));
  }, [cover]);
  return color;
}

/**
 * Cor de uma música: o matiz que mais aparece na capa, sempre com a mesma claridade e a mesma
 * saturação suave. Assim toda capa dá uma cor legível no escuro. Capa cinza não dá cor (null).
 */
async function coverColor(src: string): Promise<string | null> {
  const image = new Image();
  image.src = src;
  await image.decode();

  const size = 40;
  const canvas = new OffscreenCanvas(size, size).getContext("2d")!;
  canvas.drawImage(image, 0, 0, size, size);
  const { data } = canvas.getImageData(0, 0, size, size);

  // Soma as cores em 12 fatias do círculo; somar tudo junto faria azul e laranja virarem cinza.
  const slices = Array.from({ length: 12 }, () => ({ a: 0, b: 0, weight: 0 }));
  for (let i = 0; i < data.length; i += 4) {
    const { a, b } = oklab(data[i], data[i + 1], data[i + 2]);
    const slice = slices[Math.floor(((Math.atan2(b, a) / Math.PI + 1) / 2) * 11.999)];
    slice.a += a;
    slice.b += b;
    slice.weight += Math.hypot(a, b);
  }
  const main = slices.reduce((x, y) => (y.weight > x.weight ? y : x));
  // Capa em preto e branco dá 0; uma quase toda branca com um desenho azul-claro, 0,006.
  if (main.weight / (size * size) < 0.003) return null;
  const hue = (Math.atan2(main.b, main.a) * 180) / Math.PI;
  return `oklch(0.82 0.085 ${Math.round((hue + 360) % 360)})`;
}

/** Eixos de cor do OKLab (https://bottosson.github.io/posts/oklab/). */
function oklab(red: number, green: number, blue: number) {
  const [r, g, b] = [red, green, blue].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return { a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s };
}
