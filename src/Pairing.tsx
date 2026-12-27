import { useMemo, useState } from 'react'
import QRCode from 'qrcode'
import { Check, Copy, RefreshCw, Smartphone, LoaderCircle, LockKeyhole } from 'lucide-react'

export interface Invite {
  link: string
  code: string
  locked: boolean
  until: number
}
export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const temp = document.createElement('textarea')
    temp.value = text
    document.body.append(temp)
    temp.select()
    const ok = document.execCommand('copy')
    temp.remove()
    if (!ok) throw Error('Copy unavailable. Select the text to copy it.')
  }
}

function QR({ url }: { url: string }) {
  const m = useMemo(() => QRCode.create(url, { errorCorrectionLevel: 'H' }).modules, [url])
  const n = m.size
  const marks = [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ]
  let path = ''
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (!m.get(y, x) || marks.some(([a, b]) => x >= a && x < a + 7 && y >= b && y < b + 7)) continue
      path += 'M' + x + ' ' + y + 'h1.015v1.015h-1.015z'
    }
  return (
    <div className="qr">
      <svg aria-label="Scan to pair" role="img" viewBox={`-3 -3 ${n + 6} ${n + 6}`} fill="#0b0911">
        <path d={path} />
        {marks.map(([x, y]) => (
          <g key={x + ',' + y} transform={`translate(${x} ${y})`}>
            <rect width="7" height="7" rx="1.6" />
            <rect x="1" y="1" width="5" height="5" rx=".85" fill="white" />
            <rect x="2" y="2" width="3" height="3" rx=".5" />
          </g>
        ))}
      </svg>
      <span>
        <img src="/mark.svg" alt="" />
      </span>
    </div>
  )
}

export function Orbit() {
  return (
    <div className="universe" aria-hidden>
      <svg viewBox="0 0 1100 480">
        <defs>
          <linearGradient id="line" x1="0" x2="1" y1="0" y2="0">
            <stop stopColor="#8578ff" stopOpacity=".08" />
            <stop offset=".22" stopColor="#a397ff" stopOpacity=".62" />
            <stop offset=".5" stopColor="#ac96ff" stopOpacity=".16" />
            <stop offset=".83" stopColor="#9872ff" stopOpacity=".67" />
            <stop offset="1" stopColor="#a191ff" stopOpacity=".06" />
          </linearGradient>
          <radialGradient id="star">
            <stop stopColor="#fff" />
            <stop offset=".18" stopColor="#cbbaff" />
            <stop offset=".43" stopColor="#8f68ff" stopOpacity=".48" />
            <stop offset="1" stopColor="#7d51ff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g transform="rotate(-10 550 240)" fill="none" stroke="url(#line)">
          {[470, 394, 320, 256].map((r, i) => (
            <ellipse
              key={i}
              cx="550"
              cy="240"
              rx={r}
              ry={172 - i * 22}
              opacity={[0.35, 0.65, 0.47, 0.39][i]}
              strokeDasharray={i === 0 || i === 2 ? '3 6' : undefined}
            />
          ))}
          {[
            [394, 128, 9],
            [470, 210, 6],
            [394, 315, 9],
            [320, 44, 7],
            [470, 17, 6],
            [320, 223, 5],
            [470, 152, 6],
            [394, 5, 4],
          ].map(([r, a, s], i) => (
            <circle
              key={i}
              cx={550 + Math.cos((a * Math.PI) / 180) * r}
              cy={240 + Math.sin((a * Math.PI) / 180) * { 394: 150, 470: 172, 320: 128 }[r]!}
              r={s}
              fill="url(#star)"
              stroke="none"
            />
          ))}
        </g>
      </svg>
      <div className="photo portrait" />
      <div className="photo moonwalk" />
    </div>
  )
}

export function Pairing({
  invite,
  refresh,
  join,
  notify,
  compact = false,
  phone = false,
}: {
  invite?: Invite
  refresh: () => void
  join?: () => void
  notify: (msg: string) => void
  compact?: boolean
  phone?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const code = invite?.code
  return (
    <section className={'pairing' + (compact ? ' compact' : '')}>
      {!compact && (
        <>
          <h1>{phone ? 'Pair another device' : 'Connect your phone'}</h1>
          <p>
            {phone
              ? 'Open Flick on the other phone and tap Scan QR code.'
              : 'Scan the QR code with your phone’s camera to pair.'}
          </p>
        </>
      )}
      <div className="stage">
        {!compact && <Orbit />}
        <div className="scanner">
          <i />
          <i />
          <i />
          <i />
          {invite?.locked ? (
            <div className="locked">
              <LockKeyhole />
              Pairing paused<button onClick={refresh}>Enable pairing</button>
            </div>
          ) : invite ? (
            <QR url={invite.link} />
          ) : (
            <LoaderCircle className="spin" />
          )}
        </div>
      </div>
      {!invite?.locked && (
        <>
          <div className="manual">Or use pairing code</div>
          <div className="code">
            <b>
              {code?.slice(0, 3) || '···'} {code?.slice(3) || '···'}
            </b>
            <button
              aria-label="Copy pairing code"
              title="Copy pairing code"
              disabled={!code}
              onClick={async () => {
                try {
                  await copy(code!)
                  setCopied(true)
                  notify('Pairing code copied')
                  setTimeout(() => setCopied(false), 1800)
                } catch {
                  notify('Select the code to copy it manually')
                }
              }}
            >
              {copied ? <Check /> : <Copy />}
            </button>
            <button
              aria-label="Refresh pairing code"
              title="Generate a new QR and pairing code"
              onClick={refresh}
              disabled={!code}
            >
              <RefreshCw />
            </button>
          </div>
        </>
      )}
      {join && (
        <button className="link join" onClick={join}>
          <Smartphone />
          {phone ? 'Back to pairing' : 'Enter a code instead'}
        </button>
      )}
    </section>
  )
}
