import { scryptSync } from 'node:crypto'
import { seed } from '../schema/seed.js'
import { digits } from '../utils/transaction.js'

const initialAccounts = [
  { id: 'ari', name: 'Ari', role: 'user', nim: '241401001' },
  { id: 'nia', name: 'Nia', role: 'user', nim: '241401002' },
  { id: 'bima', name: 'Bima', role: 'user', nim: '241401003' },
  { id: 'satpam', name: 'Satpam Fasilkom-TI', role: 'staff' },
  { id: 'kebersihan', name: 'Petugas Kebersihan', role: 'staff' },
  { id: 'admin', name: 'Admin kampus', role: 'admin' },
]

export function createMemoryState() {
  const accounts = new Map(initialAccounts.map(u => [u.id, {
    ...u, email: u.id + '@findback.test', hash: scryptSync('Kampus-' + u.id + '-26', u.id, 32),
    active: u.id !== 'kebersihan',
  }]))
  const sessions = new Map()
  const notices = []
  const notifiedMatches = new Set()
  const submissions = new Map()
  const directChats = []
  const items = structuredClone(seed).map(raw => {
    const found = raw.type === 'temuan', pending = raw.id === 5
    const author = raw.id === 2 ? 'nia' : raw.id === 4 ? 'bima' : 'ari'
    const custodian = found ? raw.id === 1 ? 'satpam' : author : null
    const {owner, code, holder, keeper, ...fields} = raw
    return {...fields, complaints:[], lastActivity:Date.now(), author, custodian, target:pending?'kebersihan':null, deposit:pending?digits():null, secret:({1:'Ada kartu perpustakaan dan sobekan tiket biru di saku dalam.',3:'Huruf A tergores di belakang kepala kunci.',5:'Selubung kartu bertanda bintang kecil.'})[raw.id] || '', claims:[], returned:raw.status==='Dikembalikan', arbitration:false, archived:false}
  })
  return { accounts, sessions, notices, notifiedMatches, submissions, directChats, items, sequence: Math.max(0, ...items.map(item => item.id)) }
}
