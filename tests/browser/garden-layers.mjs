// Run inside the browser against the rendered garden, independent of CSS module names.
export function gardenLayersAreSeparate(garden) {
  const masked = [...garden.querySelectorAll("*")].filter(el => {
    const style = getComputedStyle(el);
    return (style.maskImage || style.webkitMaskImage || "none") !== "none";
  });
  const ground = garden.querySelector('svg[viewBox="0 0 800 180"]');
  const figure = garden.querySelector('svg[viewBox$="230 200"]');
  const pot = garden.querySelector(".journal-pot");
  const books = garden.querySelector(".journal-book-stack");
  return Boolean(ground && figure && pot && books && masked.length === 1 &&
    masked[0].contains(ground) && [figure, pot, books].every(el => !masked[0].contains(el)));
}
