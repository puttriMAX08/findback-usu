import { randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { allow, check, field } from '../utils/validation.js'

export const publicUser = ({ id, name, role }) => ({ id, name, role })

export function createAccountsService({ accounts, sessions }) {
  const user = token => accounts.get(sessions.get(token))
  function session(u) {
    check(u?.active, 'Akun petugas menunggu persetujuan admin.', 403)
    const token = randomUUID()
    sessions.set(token,u.id)
    return {token,user:publicUser(u)}
  }
  function auth(action,b) {
    if(action === 'register') {
      const name=field(b.name,'nama',80), email=field(b.email,'email',120).toLowerCase(), nim=field(b.nim,'NIM',32)
      const password=field(b.password,'kata sandi',128)
      check(password.length>=8 && /^\S+@\S+\.\S+$/.test(email) && /^\d+$/.test(nim),'Email, NIM, atau kata sandi tidak valid.',400)
      check(![...accounts.values()].some(u=>u.email===email || u.nim===nim),'Email atau NIM sudah digunakan.')
      const id=randomUUID()
      const u={id,name,email,nim,role:'user',active:true,hash:scryptSync(password,id,32)}
      accounts.set(id,u)
      return session(u)
    }
    const login=field(b.login,'NIM atau email',120).toLowerCase(), password=field(b.password,'kata sandi',128)
    const account=[...accounts.values()].find(u=>u.email===login || u.nim===login)
    check(account?.hash && timingSafeEqual(account.hash,scryptSync(password,account.id,32)), 'NIM/email atau kata sandi salah.',401)
    return session(account)
  }
  function activate(u, id) {
    allow(u.role === 'admin')
    const account = accounts.get(id)
    check(account?.role === 'staff', 'Akun petugas tidak ditemukan.', 404)
    account.active = true
  }

  return { auth, user, activate, logout: token => sessions.delete(token) }
}
