import { randomInt } from 'node:crypto'

export const timestamp = () => new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB'
export const digits = () => String(randomInt(100000, 1000000))
