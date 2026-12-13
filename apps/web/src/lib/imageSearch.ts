/** صورة اختارتها الزبونة من زر الكاميرا بالهيدر، بتستناها قائمة المنتجات بالرئيسية. */
let pending: File | null = null;

export function queueImageSearch(file: File) {
  pending = file;
  window.dispatchEvent(new Event("wasla:image-search"));
}

export function takeQueuedImage(): File | null {
  const f = pending;
  pending = null;
  return f;
}
