/** What `pending` resolves to, or `otherwise` when that takes longer than `ms`. */
export function within<T, F>(pending: Promise<T>, ms: number, otherwise: F): Promise<T | F> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(otherwise), ms);
    pending.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
