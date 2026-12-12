export function loadActor(store) {
  return async (req, res, next) => {
    req.token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    req.actor = req.token ? await store.user(req.token) : undefined
    next()
  }
}

export function requireActor(req, res, next) {
  if (req.actor) return next()
  res.status(401).json({ error: 'Masuk kembali untuk melanjutkan.' })
}
