import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Mic, MicOff, Search, Plus, Users, IndianRupee, TrendingUp,
  Wallet, ArrowDownLeft, ArrowUpRight, X, Check, Pencil, Trash2,
   Download, RotateCcw, History, Volume2, UserRound,
  MessageCircle, Share2, Printer
} from 'lucide-react'
import { jsPDF } from 'jspdf'
import './App.css'

type TxType = 'credit' | 'payment'

type Transaction = {
  id: string
  type: TxType
  date: string
  amount: number
  item?: string
  quantity?: string
  note?: string
  method?: string
  createdAt: string
  updatedAt?: string
}

type AuditEntry = {
  id: string
  at: string
  action: string
  before?: Transaction
  after?: Transaction
}

type Customer = {
  id: string
  name: string
  phone?: string
  createdAt: string
  transactions: Transaction[]
  audit: AuditEntry[]
}

type SpeechRecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: any) => void) | null
  onerror: ((event: any) => void) | null
  onend: (() => void) | null
  onstart: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike
    webkitSpeechRecognition?: new () => SpeechRecognitionLike
  }
}

const STORE_KEY = 'voiceKhataCustomersV2'

const money = (n: number) =>
  `Rs. ${new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2
  }).format(n || 0)}`

const today = () => new Date().toISOString().slice(0, 10)

const uid = () =>
  `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

const balanceOf = (c: Customer) =>
  c.transactions.reduce(
    (s, t) => s + (t.type === 'credit' ? t.amount : -t.amount),
    0
  )

const totalCredit = (c: Customer) =>
  c.transactions
    .filter(t => t.type === 'credit')
    .reduce((s, t) => s + t.amount, 0)

const totalPaid = (c: Customer) =>
  c.transactions
    .filter(t => t.type === 'payment')
    .reduce((s, t) => s + t.amount, 0)

const initialCustomers: Customer[] = []

function App() {
  const [customers, setCustomers] = useState<Customer[]>(() => {
    try {
      return JSON.parse(
        localStorage.getItem(STORE_KEY) || '[]'
      ) as Customer[]
    } catch {
      return initialCustomers
    }
  })

  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showCustomerForm, setShowCustomerForm] = useState(false)
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')

  const [txType, setTxType] = useState<TxType>('credit')
  const [txAmount, setTxAmount] = useState('')
  const [txDate, setTxDate] = useState(today())
  const [txItem, setTxItem] = useState('')
  const [txQty, setTxQty] = useState('')
  const [txNote, setTxNote] = useState('')
  const [txMethod, setTxMethod] = useState('Cash')
  const [editingTx, setEditingTx] = useState<Transaction | null>(null)

  const [listening, setListening] = useState(false)
  const [speechText, setSpeechText] = useState('')
  const [language, setLanguage] = useState<'hi-IN' | 'en-IN'>('hi-IN')
  const [notice, setNotice] = useState('')
  const [pendingVoice, setPendingVoice] = useState('')
  const [activeTab, setActiveTab] = useState<'customers' | 'ledger'>('customers')
  const [pdfBusy, setPdfBusy] = useState(false)

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const shouldListenRef = useRef(false)
  const restartTimerRef = useRef<number | null>(null)

  useEffect(() => {
    localStorage.setItem(STORE_KEY, JSON.stringify(customers))
  }, [customers])

  useEffect(() => () => {
    shouldListenRef.current = false
    if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current)
    recognitionRef.current?.abort()
  }, [])

  const selected = customers.find(c => c.id === selectedId) || null

  const filtered = useMemo(
    () =>
      customers.filter(c =>
        `${c.name} ${c.phone || ''}`
          .toLowerCase()
          .includes(search.toLowerCase())
      ),
    [customers, search]
  )

  const totalOutstanding = customers.reduce(
    (s, c) => s + Math.max(0, balanceOf(c)),
    0
  )

  const totalSales = customers.reduce((s, c) => s + totalCredit(c), 0)
  const totalPayments = customers.reduce((s, c) => s + totalPaid(c), 0)

  const totalTransactions = customers.reduce(
    (s, c) => s + c.transactions.length,
    0
  )

  function notify(msg: string) {
    setNotice(msg)
    window.setTimeout(() => setNotice(''), 3500)
  }

  function addCustomer(name: string, phone = '') {
    const clean = name.trim()

    if (!clean) return notify('ग्राहक का नाम लिखें')

    const duplicate = customers.find(
      c => c.name.toLowerCase() === clean.toLowerCase()
    )

    if (duplicate) {
      setSelectedId(duplicate.id)
      setShowCustomerForm(false)
      return notify('यह ग्राहक पहले से मौजूद है')
    }

    const c: Customer = {
      id: uid(),
      name: clean,
      phone: phone.trim(),
      createdAt: new Date().toISOString(),
      transactions: [],
      audit: []
    }

    setCustomers(prev => [c, ...prev])
    setSelectedId(c.id)
    setShowCustomerForm(false)
    setCustomerName('')
    setCustomerPhone('')
    notify(`${clean} ग्राहक जोड़ दिया गया`)
  }

  function saveTransaction() {
    if (!selected) return notify('पहले ग्राहक चुनें')

    const amount = Number(txAmount)

    if (!Number.isFinite(amount) || amount <= 0) {
      return notify('सही रकम दर्ज करें')
    }

    const now = new Date().toISOString()

    if (editingTx) {
      const updated: Transaction = {
        ...editingTx,
        type: txType,
        date: txDate,
        amount,
        item: txType === 'credit' ? txItem.trim() : undefined,
        quantity: txType === 'credit' ? txQty.trim() : undefined,
        note: txNote.trim(),
        method: txType === 'payment' ? txMethod : undefined,
        updatedAt: now
      }

      setCustomers(prev =>
        prev.map(c =>
          c.id !== selected.id
            ? c
            : {
                ...c,
                transactions: c.transactions.map(t =>
                  t.id === editingTx.id ? updated : t
                ),
                audit: [
                  {
                    id: uid(),
                    at: now,
                    action: 'Transaction edited',
                    before: editingTx,
                    after: updated
                  },
                  ...c.audit
                ]
              }
        )
      )

      notify('Entry अपडेट हो गई')
    } else {
      const created: Transaction = {
        id: uid(),
        type: txType,
        date: txDate,
        amount,
        item: txType === 'credit' ? txItem.trim() : undefined,
        quantity: txType === 'credit' ? txQty.trim() : undefined,
        note: txNote.trim(),
        method: txType === 'payment' ? txMethod : undefined,
        createdAt: now
      }

      setCustomers(prev =>
        prev.map(c =>
          c.id !== selected.id
            ? c
            : {
                ...c,
                transactions: [created, ...c.transactions],
                audit: [
                  {
                    id: uid(),
                    at: now,
                    action: 'Transaction added',
                    after: created
                  },
                  ...c.audit
                ]
              }
        )
      )

      notify(txType === 'credit' ? 'उधार Entry सेव हो गई' : 'Payment सेव हो गई')
    }

    clearTxForm()
  }

  function clearTxForm() {
    setEditingTx(null)
    setTxAmount('')
    setTxDate(today())
    setTxItem('')
    setTxQty('')
    setTxNote('')
    setTxMethod('Cash')
  }

  function editTransaction(t: Transaction) {
    setEditingTx(t)
    setTxType(t.type)
    setTxAmount(String(t.amount))
    setTxDate(t.date)
    setTxItem(t.item || '')
    setTxQty(t.quantity || '')
    setTxNote(t.note || '')
    setTxMethod(t.method || 'Cash')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function deleteTransaction(t: Transaction) {
    if (
      !selected ||
      !confirm('क्या आप इस entry को हटाना चाहते हैं? हिसाब में बदलाव दर्ज रहेगा।')
    ) return

    const now = new Date().toISOString()

    const reversal: Transaction = {
      ...t,
      id: uid(),
      type: t.type === 'credit' ? 'payment' : 'credit',
      note: `Reversal of deleted entry: ${t.note || t.item || t.id}`,
      createdAt: now
    }

    setCustomers(prev =>
      prev.map(c =>
        c.id !== selected.id
          ? c
          : {
              ...c,
              transactions: [reversal, ...c.transactions],
              audit: [
                {
                  id: uid(),
                  at: now,
                  action: 'Transaction reversed (delete)',
                  before: t,
                  after: reversal
                },
                ...c.audit
              ]
            }
      )
    )

    notify('Entry reverse कर दी गई')
  }

  function parseVoice(text: string) {
    const raw = text.trim()
    if (!raw) return

    const yes = /^(हाँ|हां|yes|जी|ठीक है|confirm|save)$/i.test(raw)

    if (pendingVoice && yes) {
      executeVoice(pendingVoice)
      setPendingVoice('')
      setSpeechText('')
      return
    }

    if (/^(नहीं|no|cancel)$/i.test(raw)) {
      setPendingVoice('')
      notify('Voice entry रद्द कर दी गई')
      return
    }

    const addMatch = raw.match(
      /(?:नया ग्राहक|ग्राहक जोड़ो|ग्राहक जोड़ें|add customer|new customer)\s+(.+)/i
    )

    if (addMatch) {
      const name = addMatch[1].replace(/[।.!?]$/, '').trim()
      setPendingVoice(`नया ग्राहक: ${name}`)
      notify(`सुनाई दिया: ${name}। नीचे पुष्टि करें।`)
      return
    }

    const customer = customers.find(c =>
      raw.toLowerCase().includes(c.name.toLowerCase())
    )

    if (!customer) {
      notify('ग्राहक का नाम नहीं मिला। पहले ग्राहक जोड़ें या नाम के साथ बोलें।')
      return
    }

    const amountMatch = raw.match(
      /(?:₹|रुपये|रुपया|rs\.?|rupees?)?\s*(\d[\d,]*(?:\.\d+)?)/i
    )

    const amount = amountMatch
      ? Number(amountMatch[1].replace(/,/g, ''))
      : 0

    if (!amount) {
      notify('रकम स्पष्ट नहीं मिली। उदाहरण: राम को 500 रुपये उधार दिए')
      return
    }

    const isPayment =
      /जमा|भुगतान|पेमेंट|मिला|paid|received|payment/i.test(raw) &&
      !/उधार|बाकी|credit|देना है/i.test(raw)

    const type: TxType = isPayment ? 'payment' : 'credit'

    const item = raw
      .replace(customer.name, '')
      .replace(/\d[\d,]*(?:\.\d+)?/g, '')
      .replace(/रुपये|रुपया|rs\.?|rupees?|उधार|दिए|दिया|जमा|किए|किया|मिला|भुगतान|पेमेंट|paid|received|payment|को|ने|का|की|के|है|था/gi, '')
      .trim()

    const summary =
      `${customer.name} — ${type === 'credit' ? 'उधार' : 'Payment'} ${money(amount)}`

    setPendingVoice(JSON.stringify({
      customerId: customer.id,
      type,
      amount,
      item
    }))

    notify(`${summary}। पुष्टि करने के लिए नीचे "हाँ, सेव करें" दबाएँ।`)
  }

  function executeVoice(serialized: string) {
    try {
      const data = JSON.parse(serialized) as {
        customerId: string
        type: TxType
        amount: number
        item: string
      }

      const now = new Date().toISOString()

      const tx: Transaction = {
        id: uid(),
        type: data.type,
        amount: data.amount,
        date: today(),
        item: data.type === 'credit' ? data.item : undefined,
        note: 'Voice entry',
        createdAt: now
      }

      setCustomers(prev =>
        prev.map(c =>
          c.id !== data.customerId
            ? c
            : {
                ...c,
                transactions: [tx, ...c.transactions],
                audit: [
                  {
                    id: uid(),
                    at: now,
                    action: 'Voice transaction added',
                    after: tx
                  },
                  ...c.audit
                ]
              }
        )
      )

      setSelectedId(data.customerId)
      notify('Voice entry सेव हो गई')
    } catch {
      notify('Voice entry समझ नहीं आई')
    }
  }

  function startListening() {
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition

    if (!Speech) {
      notify('इस browser में voice typing उपलब्ध नहीं है। Chrome में खोलें।')
      return
    }

    try {
      shouldListenRef.current = true

      const recognition = new Speech()
      recognition.lang = language
      recognition.continuous = true
      recognition.interimResults = true

      recognition.onstart = () => setListening(true)

      recognition.onresult = (event: any) => {
        let interim = ''
        let finalText = ''

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i]
          if (result.isFinal) finalText += result[0].transcript
          else interim += result[0].transcript
        }

        const spoken = `${finalText}${interim}`.trim()

        if (spoken) setSpeechText(spoken)

        if (finalText.trim()) {
          setSpeechText(finalText.trim())
          setPendingVoice('')
          parseVoice(finalText.trim())
        }
      }

      recognition.onerror = (event: any) => {
        if (event.error !== 'no-speech' && event.error !== 'aborted') {
          notify(`Mic: ${event.error}`)
        }
      }

      recognition.onend = () => {
        if (shouldListenRef.current) {
          restartTimerRef.current = window.setTimeout(() => {
            try {
              recognition.start()
            } catch {
              // Browser may already be starting
            }
          }, 450)
        } else {
          setListening(false)
        }
      }

      recognitionRef.current = recognition
      recognition.start()
    } catch {
      shouldListenRef.current = false
      setListening(false)
      notify('Microphone शुरू नहीं हो पाया। Chrome permission जाँचें।')
    }
  }

  function stopListening() {
    shouldListenRef.current = false

    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current)
    }

    recognitionRef.current?.stop()
    setListening(false)
  }

  // Create a ledger PDF.
  // Note: jsPDF's built-in fonts do not support Devanagari characters.
  // This version uses English headings and customer/transaction text as entered.
  function createLedgerPDF(customer: Customer) {
    const doc = new jsPDF()
    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()
    const left = 14
    const right = pageWidth - 14

    const rows = [...customer.transactions].sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.createdAt.localeCompare(b.createdAt)
    )

    let y = 18

    // Store name: only this heading is larger
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(14)
    doc.text('SHREE RADHE MEDICAL STORE', left, y)

    // All remaining text: same size and bold
    y += 9
    doc.setFontSize(10)
    doc.text('CUSTOMER LEDGER', left, y)

    y += 8
    doc.text(`Customer: ${customer.name}`, left, y)

    y += 6
    doc.text(`Mobile: ${customer.phone || 'Not provided'}`, left, y)

    y += 6
    doc.text(`Generated: ${new Date().toLocaleString('en-IN')}`, left, y)

    y += 10

    // Table headings
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)

    doc.text('Date', left, y)
    doc.text('Details', 43, y)
    doc.text('Type', 125, y)
    doc.text('Amount', right, y, { align: 'right' })

    y += 3
    doc.line(left, y, right, y)
    y += 7

    // Transaction rows: same font size and bold
    rows.forEach(t => {
      const details = [
        t.item,
        t.quantity,
        t.note,
        t.method
      ].filter(Boolean).join(' / ')

      const detailLines = doc.splitTextToSize(details || '-', 76)
      const rowHeight = Math.max(8, detailLines.length * 5)

      if (y + rowHeight > pageHeight - 35) {
        doc.addPage()
        y = 18
      }

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(10)

      doc.text(t.date, left, y)
      doc.text(detailLines, 43, y)
      doc.text(t.type === 'credit' ? 'Credit' : 'Payment', 125, y)
      doc.text(money(t.amount), right, y, { align: 'right' })

      y += rowHeight
      doc.setDrawColor(220, 220, 220)
      doc.line(left, y - 3, right, y - 3)
    })

    // Summary
    if (y + 30 > pageHeight - 10) {
      doc.addPage()
      y = 18
    }

    y += 8
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)

    doc.text(`Total Credit: ${money(totalCredit(customer))}`, left, y)

    y += 8
    doc.text(`Total Payment: ${money(totalPaid(customer))}`, left, y)

    y += 8
    doc.text(`BALANCE DUE: ${money(balanceOf(customer))}`, left, y)

    return doc
  }

  function getPdfFileName(customer: Customer) {
    const safeName = customer.name.replace(/[^a-z0-9-_]/gi, '_')
    return `Voice-Khata-${safeName}-${today()}.pdf`
  }

  async function downloadLedgerPDF() {
    if (!selected || pdfBusy) return

    try {
      setPdfBusy(true)
      const doc = createLedgerPDF(selected)
      doc.save(getPdfFileName(selected))
      notify('PDF डाउनलोड हो गई')
    } catch (error) {
      console.error(error)
      notify('PDF बनाने में समस्या आई')
    } finally {
      setPdfBusy(false)
    }
  }

  async function shareLedgerPDF() {
    if (!selected || pdfBusy) return

    try {
      setPdfBusy(true)

      const doc = createLedgerPDF(selected)
      const blob = doc.output('blob')
      const file = new File(
        [blob],
        getPdfFileName(selected),
        { type: 'application/pdf' }
      )

      if (
        navigator.share &&
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title: `${selected.name} Ledger`,
          text: `Shree Radhe Medical Store - ${selected.name} account`
        })
        notify('Share विकल्प खुल गया')
      } else {
        doc.save(getPdfFileName(selected))
        notify('इस डिवाइस में PDF direct share उपलब्ध नहीं है। PDF डाउनलोड कर दी गई है।')
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        notify('Sharing रद्द कर दी गई')
      } else {
        console.error(error)
        notify('PDF शेयर नहीं हो पाई')
      }
    } finally {
      setPdfBusy(false)
    }
  }

  function printLedgerPDF() {
    if (!selected || pdfBusy) return

    try {
      const doc = createLedgerPDF(selected)
      const blob = doc.output('blob')
      const url = URL.createObjectURL(blob)
      const printWindow = window.open(url, '_blank')

      if (!printWindow) {
        URL.revokeObjectURL(url)
        doc.save(getPdfFileName(selected))
        return notify('PDF डाउनलोड कर दी है। उसे खोलकर Print करें।')
      }

      notify('PDF खुल रही है। PDF में Print विकल्प चुनें।')

      window.setTimeout(() => {
        URL.revokeObjectURL(url)
      }, 60000)
    } catch (error) {
      console.error(error)
      notify('Print PDF बनाने में समस्या आई')
    }
  }

  function shareWhatsApp() {
    if (!selected) return

    const message = [
      `नमस्ते ${selected.name},`,
      '',
      'Shree Radhe Medical Store - Account Summary',
      `Total Udhar: ${money(totalCredit(selected))}`,
      `Total Payment: ${money(totalPaid(selected))}`,
      `Current Balance: ${money(balanceOf(selected))}`,
      '',
      'धन्यवाद।'
    ].join('\n')

    const phone = (selected.phone || '').replace(/\D/g, '')
    const whatsappNumber = phone
      ? (phone.length === 10 ? `91${phone}` : phone)
      : ''

    const url = whatsappNumber
      ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`
      : `https://wa.me/?text=${encodeURIComponent(message)}`

    window.open(url, '_blank', 'noopener,noreferrer')
  }

  function exportBackup() {
    const blob = new Blob(
      [
        JSON.stringify({
          app: 'Voice Khata',
          version: 2,
          exportedAt: new Date().toISOString(),
          customers
        }, null, 2)
      ],
      { type: 'application/json' }
    )

    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `voice-khata-backup-${today()}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  function importBackup(file?: File) {
    if (!file) return

    const reader = new FileReader()

    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result))

        if (!Array.isArray(parsed.customers)) throw new Error()

        if (confirm('Backup import करने से मौजूदा डेटा replace हो जाएगा। जारी रखें?')) {
          setCustomers(parsed.customers)
          setSelectedId(null)
          notify('Backup restore हो गया')
        }
      } catch {
        notify('यह valid Voice Khata backup नहीं है')
      }
    }

    reader.readAsText(file)
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><Wallet size={22} /></div>
          <div>
            <strong>Voice Khata</strong>
            <small>Smart Customer Ledger</small>
          </div>
        </div>

        <div className="top-actions">
          <button className="icon-button" title="Export backup" onClick={exportBackup}>
            <Download size={19} />
          </button>

          <label className="icon-button file-label" title="Import backup">
            <RotateCcw size={19} />
            <input
              type="file"
              accept="application/json"
              onChange={e => importBackup(e.target.files?.[0])}
            />
          </label>
        </div>
      </header>

      <main className="main-content">
        <section className="welcome-row">
          <div>
            <p className="eyebrow">SHREE RADHE MEDICAL STORE</p>
            <h1>नमस्ते! आपका खाता</h1>
            <p className="subtext">बोलकर उधार और भुगतान का हिसाब रखें।</p>
          </div>

          <button className="primary-button" onClick={() => setShowCustomerForm(true)}>
            <Plus size={18} /> नया ग्राहक
          </button>
        </section>

        <section className="stats-grid">
          <div className="stat-card">
            <span className="stat-icon blue"><Users size={20} /></span>
            <div><small>कुल ग्राहक</small><strong>{customers.length}</strong></div>
          </div>

          <div className="stat-card">
            <span className="stat-icon orange"><TrendingUp size={20} /></span>
            <div><small>कुल उधार</small><strong>{money(totalSales)}</strong></div>
          </div>

          <div className="stat-card">
            <span className="stat-icon green"><Wallet size={20} /></span>
            <div><small>कुल भुगतान</small><strong>{money(totalPayments)}</strong></div>
          </div>

          <div className="stat-card">
            <span className="stat-icon red"><IndianRupee size={20} /></span>
            <div><small>बाकी लेना है</small><strong>{money(totalOutstanding)}</strong></div>
          </div>
        </section>

        <section className="voice-card">
          <div className="voice-head">
            <div>
              <h2><Volume2 size={20} /> Voice Entry</h2>
              <p>ग्राहक का नाम और रकम बोलें</p>
            </div>

            <div className="language-switch">
              <button
                className={language === 'hi-IN' ? 'active' : ''}
                onClick={() => setLanguage('hi-IN')}
              >हिंदी</button>

              <button
                className={language === 'en-IN' ? 'active' : ''}
                onClick={() => setLanguage('en-IN')}
              >English</button>
            </div>
          </div>

          <button
            className={`mic-button ${listening ? 'is-listening' : ''}`}
            onClick={listening ? stopListening : startListening}
          >
            {listening ? <MicOff size={29} /> : <Mic size={29} />}
          </button>

          <div className="mic-status">
            {listening
              ? <><span className="pulse-dot" /> सुन रहा हूँ… बंद करने के लिए दबाएँ</>
              : 'सुनना शुरू करने के लिए माइक्रोफोन दबाएँ'}
          </div>

          {speechText && (
            <div className="spoken-text">
              <small>आपने कहा:</small>
              <p>{speechText}</p>
            </div>
          )}

          {pendingVoice && (
            <div className="confirm-box">
              <span>
                {pendingVoice.startsWith('{')
                  ? 'इस Voice Entry को सेव करें?'
                  : pendingVoice}
              </span>

              <button
                className="confirm-button"
                onClick={() => {
                  if (pendingVoice.startsWith('{')) {
                    executeVoice(pendingVoice)
                  } else {
                    const name = pendingVoice.replace('नया ग्राहक: ', '')
                    addCustomer(name)
                  }
                  setPendingVoice('')
                }}
              >
                <Check size={16} /> हाँ, सेव करें
              </button>

              <button className="cancel-button" onClick={() => setPendingVoice('')}>
                रद्द
              </button>
            </div>
          )}

          <p className="voice-example">
            उदाहरण: “राम को 500 रुपये की दवाई उधार दी” या “श्याम ने 200 रुपये जमा किए”
          </p>
        </section>

        <div className="content-tabs">
          <button
            className={activeTab === 'customers' ? 'selected' : ''}
            onClick={() => setActiveTab('customers')}
          >ग्राहक सूची</button>

          <button
            className={activeTab === 'ledger' ? 'selected' : ''}
            onClick={() => setActiveTab('ledger')}
          >चुना हुआ खाता</button>
        </div>

        {activeTab === 'customers' ? (
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>ग्राहक</h2>
                <p>{customers.length} ग्राहक दर्ज हैं</p>
              </div>

              <div className="search-box">
                <Search size={18} />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="ग्राहक खोजें..."
                />
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="empty-state">
                <UserRound size={34} />
                <strong>{customers.length ? 'कोई ग्राहक नहीं मिला' : 'अभी कोई ग्राहक नहीं है'}</strong>
                <span>नया ग्राहक जोड़कर शुरुआत करें।</span>
                <button className="primary-button" onClick={() => setShowCustomerForm(true)}>
                  <Plus size={17} /> ग्राहक जोड़ें
                </button>
              </div>
            ) : (
              <div className="customer-list">
                {filtered.map(c => (
                  <button
                    className={`customer-row ${selectedId === c.id ? 'chosen' : ''}`}
                    key={c.id}
                    onClick={() => {
                      setSelectedId(c.id)
                      setActiveTab('ledger')
                    }}
                  >
                    <span className="avatar">{c.name.slice(0, 1).toUpperCase()}</span>

                    <span className="customer-info">
                      <strong>{c.name}</strong>
                      <small>{c.phone || `${c.transactions.length} entries`}</small>
                    </span>

                    <span className="customer-balance">
                      <small>बाकी रकम</small>
                      <strong className={balanceOf(c) > 0 ? 'due' : 'settled'}>
                        {money(balanceOf(c))}
                      </strong>
                    </span>

                    <span className="chevron">›</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        ) : (
          <section className="panel ledger-panel">
            {!selected ? (
              <div className="empty-state">
                <UserRound size={34} />
                <strong>पहले ग्राहक चुनें</strong>
                <span>ग्राहक सूची से किसी ग्राहक का खाता खोलें।</span>
                <button className="secondary-button" onClick={() => setActiveTab('customers')}>
                  ग्राहक सूची खोलें
                </button>
              </div>
            ) : (
              <>
                <div className="ledger-title">
                  <div>
                    <p className="eyebrow">CUSTOMER LEDGER</p>
                    <h2>{selected.name}</h2>
                    <p>{selected.phone || 'फोन नंबर उपलब्ध नहीं'}</p>
                  </div>

                  <div className="ledger-actions">
                    <button className="secondary-button" onClick={shareWhatsApp}>
                      <MessageCircle size={16} /> WhatsApp
                    </button>

                    <button
                      className="secondary-button"
                      onClick={downloadLedgerPDF}
                      disabled={pdfBusy}
                    >
                      <Download size={16} /> PDF डाउनलोड
                    </button>

                    <button
                      className="secondary-button"
                      onClick={shareLedgerPDF}
                      disabled={pdfBusy}
                    >
                      <Share2 size={16} /> PDF शेयर
                    </button>

                    <button
                      className="secondary-button"
                      onClick={printLedgerPDF}
                      disabled={pdfBusy}
                    >
                      <Printer size={16} /> Print
                    </button>

                    <button
                      className="icon-button"
                      onClick={() => {
                        if (confirm('क्या इस ग्राहक को हटाना चाहते हैं? सभी ledger data भी हटेगा।')) {
                          setCustomers(prev => prev.filter(c => c.id !== selected.id))
                          setSelectedId(null)
                          notify('ग्राहक हटा दिया गया')
                        }
                      }}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </div>

                <div className="balance-banner">
                  <div>
                    <small>वर्तमान बाकी</small>
                    <strong>{money(balanceOf(selected))}</strong>
                  </div>

                  <div className="balance-breakdown">
                    <span>उधार <b>{money(totalCredit(selected))}</b></span>
                    <span>जमा <b>{money(totalPaid(selected))}</b></span>
                  </div>
                </div>

                <div className="entry-form">
                  <div className="form-heading">
                    <h3>{editingTx ? 'Entry Edit करें' : 'नई Entry'}</h3>
                    {editingTx && (
                      <button className="text-button" onClick={clearTxForm}>
                        Cancel edit
                      </button>
                    )}
                  </div>

                  <div className="type-switch">
                    <button
                      className={txType === 'credit' ? 'credit-active' : ''}
                      onClick={() => setTxType('credit')}
                    >
                      <ArrowUpRight size={16} /> उधार बिक्री
                    </button>

                    <button
                      className={txType === 'payment' ? 'payment-active' : ''}
                      onClick={() => setTxType('payment')}
                    >
                      <ArrowDownLeft size={16} /> भुगतान मिला
                    </button>
                  </div>

                  <div className="form-grid">
                    <label>
                      रकम (₹)
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={txAmount}
                        onChange={e => setTxAmount(e.target.value)}
                        placeholder="जैसे 500"
                      />
                    </label>

                    <label>
                      तारीख
                      <input
                        type="date"
                        value={txDate}
                        onChange={e => setTxDate(e.target.value)}
                      />
                    </label>

                    {txType === 'credit' && (
                      <>
                        <label>
                          दवाई / सामान
                          <input
                            value={txItem}
                            onChange={e => setTxItem(e.target.value)}
                            placeholder="दवाई का नाम"
                          />
                        </label>

                        <label>
                          मात्रा
                          <input
                            value={txQty}
                            onChange={e => setTxQty(e.target.value)}
                            placeholder="जैसे 2 strip"
                          />
                        </label>
                      </>
                    )}

                    {txType === 'payment' && (
                      <label>
                        भुगतान का तरीका
                        <select
                          value={txMethod}
                          onChange={e => setTxMethod(e.target.value)}
                        >
                          <option>Cash</option>
                          <option>UPI</option>
                          <option>Bank</option>
                          <option>Other</option>
                        </select>
                      </label>
                    )}

                    <label className="full-field">
                      नोट / विवरण
                      <input
                        value={txNote}
                        onChange={e => setTxNote(e.target.value)}
                        placeholder="वैकल्पिक विवरण"
                      />
                    </label>
                  </div>

                  <button className="save-button" onClick={saveTransaction}>
                    <Check size={17} />
                    {editingTx ? 'बदलाव सेव करें' : 'Entry सेव करें'}
                  </button>
                </div>

                <div className="history-heading">
                  <h3><History size={18} /> Transaction History</h3>
                  <span>{selected.transactions.length} entries</span>
                </div>

                {selected.transactions.length === 0 ? (
                  <div className="empty-small">अभी कोई लेन-देन दर्ज नहीं है।</div>
                ) : (
                  <div className="transaction-list">
                    {[...selected.transactions]
                      .sort((a, b) =>
                        b.date.localeCompare(a.date) ||
                        b.createdAt.localeCompare(a.createdAt)
                      )
                      .map(t => (
                        <div className="transaction-row" key={t.id}>
                          <span className={`tx-icon ${t.type}`}>
                            {t.type === 'credit'
                              ? <ArrowUpRight size={18} />
                              : <ArrowDownLeft size={18} />}
                          </span>

                          <div className="tx-info">
                            <strong>
                              {t.type === 'credit'
                                ? (t.item || 'उधार बिक्री')
                                : 'भुगतान प्राप्त'}
                            </strong>

                            <small>
                              {t.date}
                              {t.quantity ? ` · ${t.quantity}` : ''}
                              {t.method ? ` · ${t.method}` : ''}
                              {t.note ? ` · ${t.note}` : ''}
                            </small>
                          </div>

                          <strong className={`tx-amount ${t.type}`}>
                            {t.type === 'credit' ? '+' : '−'}{money(t.amount)}
                          </strong>

                          <button
                            className="tiny-icon"
                            title="Edit"
                            onClick={() => editTransaction(t)}
                          >
                            <Pencil size={15} />
                          </button>

                          <button
                            className="tiny-icon"
                            title="Reverse"
                            onClick={() => deleteTransaction(t)}
                          >
                            <RotateCcw size={15} />
                          </button>
                        </div>
                      ))}
                  </div>
                )}

                {selected.audit.length > 0 && (
                  <details className="audit-details">
                    <summary>Audit History ({selected.audit.length})</summary>
                    {selected.audit.slice(0, 30).map(a => (
                      <p key={a.id}>
                        <b>{a.action}</b>
                        <small>{new Date(a.at).toLocaleString('en-IN')}</small>
                      </p>
                    ))}
                  </details>
                )}
              </>
            )}
          </section>
        )}

        <footer className="app-footer">
          <span>Voice Khata · Local data on this device</span>
          <span>{totalTransactions} transactions</span>
        </footer>
      </main>

      {showCustomerForm && (
        <div className="modal-backdrop" onClick={() => setShowCustomerForm(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-head">
              <h2>नया ग्राहक जोड़ें</h2>
              <button className="icon-button" onClick={() => setShowCustomerForm(false)}>
                <X size={19} />
              </button>
            </div>

            <label>
              ग्राहक का नाम
              <input
                autoFocus
                value={customerName}
                onChange={e => setCustomerName(e.target.value)}
                placeholder="नाम लिखें"
              />
            </label>

            <label>
              मोबाइल नंबर (वैकल्पिक)
              <input
                inputMode="tel"
                value={customerPhone}
                onChange={e => setCustomerPhone(e.target.value)}
                placeholder="मोबाइल नंबर"
              />
            </label>

            <button
              className="save-button"
              onClick={() => addCustomer(customerName, customerPhone)}
            >
              <Plus size={17} /> ग्राहक सेव करें
            </button>
          </div>
        </div>
      )}

      {notice && <div className="toast">{notice}</div>}
    </div>
  )
}

export default App