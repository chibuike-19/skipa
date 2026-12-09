// All exit-mode copy (brief §4, §16): plain English from the canvas (EX-App, ExitResult, ExitTools,
// SD-Tour ex-1…4) and the content guide (F-Content), with the brief's changes: email sign-in
// (AD-04) and no offline queue (D-16).
export const en = {
  app: { name: 'Skipa exit' },
  common: {
    tryAgain: 'Try again',
    goHome: 'Back to scanning',
    reference: 'Reference',
    signOut: 'End shift',
  },

  // Exit-F01 (AD-04: work email and a 6-digit emailed code, never a phone number).
  signIn: {
    eyebrow: 'Exit mode',
    title: 'Start your shift',
    titleAgain: 'Sign in again',
    body: 'Sign in with your own work email. We’ll email you a code.',
    emailLabel: 'Your work email',
    sendCode: 'Send code',
    codeTitle: 'Enter your code',
    codeBody: (to: string) => `We sent a 6-digit code to ${to}.`,
    codeLabel: '6-digit code',
    digit: (i: number) => `Digit ${String(i)}`,
    verify: 'Start shift',
    resendIn: (time: string) => `Resend code in ${time}`,
    resend: 'Resend code',
    changeEmail: 'Use a different email',
    note: 'Use your own email. Every check is saved with your name and the time. Your session ends after 12 hours.',
    secondStep: 'This account needs a second sign-in step. Ask your manager.',
    ended: {
      title: 'Your shift session ended',
      body: 'Checks you recorded are saved. Sign in to carry on.',
    },
    handedOver: {
      title: 'Shift handed over',
      body: 'Next checker: sign in with your own email.',
    },
  },

  // RB-03: an emailed invite opens sign-in with the address filled in.
  invite: {
    loading: 'Opening your invite…',
    welcome: (org: string) => `You’re invited to check receipts at ${org}.`,
    welcomeNoOrg: 'You’re invited to check receipts at the exit.',
    notExitTitle: 'This invite isn’t for exit mode',
    notExit: 'It’s for the store dashboard. Open the link on a computer.',
    askNew: 'Ask your manager to send you a new invite.',
    signInInstead: 'Go to sign-in',
  },

  bar: {
    title: 'Exit mode',
    titleAt: (branch: string) => `Exit · ${branch}`,
    online: 'Online',
    paused: 'No connection · checks paused',
    reconnecting: 'Reconnecting…',
    nameLabel: (name: string) => `Signed in as ${name}. Shift summary, hand over or end shift`,
  },

  // Exit-F02 ready / checking / manual.
  scan: {
    label: 'Receipt scanner',
    title: 'Scan the receipt QR',
    hint: 'On the shopper’s phone or printed receipt',
    checking: 'Checking receipt…',
    typeNumber: 'Type receipt number',
    torchOn: 'Turn torch on',
    torchOff: 'Turn torch off',
    deniedTitle: 'Camera is off',
    deniedBody:
      'Allow the camera for this site in the browser settings, or type the receipt number.',
    noCameraTitle: 'No camera found',
    noCameraBody: 'Type the receipt number printed under the QR code.',
    lastCheck: 'Last check',
    noChecks: 'No checks yet',
    thisShift: 'This shift',
    shiftCount: (checks: number, flagged: number) =>
      `${String(checks)} ${checks === 1 ? 'check' : 'checks'} · ${String(flagged)} flagged`,
    outcome: {
      clear: 'Clear',
      match: 'Matched',
      mismatch: 'Mismatch',
      invalid: 'Invalid',
      open: 'Checking',
    },
  },
  manual: {
    title: 'Type the receipt number',
    label: 'Receipt number',
    hint: 'Printed under the QR code. Use when the code won’t scan.',
    invalid: 'Type it as it’s printed, like LK-04822.',
    submit: 'Check receipt',
    back: 'Back to scanner',
  },

  // ExitResult: words, reasons and actions per result (EX-02, EX-03, 6.2).
  result: {
    items: (n: number) => `${String(n)} ${n === 1 ? 'item' : 'items'}`,
    paidAt: (time: string) => `Paid ${time}`,
    listTitle: 'All items on this receipt',
    lines: (n: number) => `${String(n)} ${n === 1 ? 'line' : 'lines'}`,
    flaggedLines: (flagged: number, lines: number) =>
      `${String(flagged)} flagged · ${String(lines)} ${lines === 1 ? 'line' : 'lines'}`,
    noItems: 'No items to show',
    noPaidItems: 'No paid items to show',
    scanNext: 'Scan next receipt',
    clear: { tag: 'Not flagged', title: 'Clear to exit', detail: 'Let the shopper through.' },
    flagged: {
      tag: 'Flagged',
      title: (n: number) => `Check ${String(n)} ${n === 1 ? 'item' : 'items'}`,
      detail: 'Tick the flagged items, then glance over the rest.',
      action: 'Start check',
    },
    large: {
      tag: 'Flagged · large basket',
      title: 'Weigh the basket',
      detail: (items: string, expected: string, tolerance: string) =>
        `${items}. Expected ${expected} (±${tolerance}).`,
      action: 'Enter weight',
    },
    random: {
      tag: 'Random check',
      title: 'Random full check',
      detail: 'Picked by the system. Check every item below.',
      action: 'Start full check',
    },
    mismatch: {
      tag: 'Mismatch recorded',
      title: 'Mismatch',
      detail: 'Send the shopper to a till. Manager alerted.',
      action: 'Send to till',
    },
    invalid: {
      tag: 'Invalid',
      already_used: {
        title: 'Already used',
        detail: (time: string | null) =>
          time === null
            ? 'This receipt has already been through the exit. Send to a till.'
            : `This receipt went through the exit at ${time}.`,
      },
      expired: {
        title: 'Expired',
        detail: (time: string | null) =>
          time === null
            ? 'The exit time for this receipt has ended. Send to a till.'
            : `Exit time ended ${time}. Send to a till.`,
      },
      not_paid: { title: 'Not paid', detail: 'No confirmed payment. Send to a till.' },
      other_branch: {
        title: 'Wrong branch',
        detail: (theirs: string | null, ours: string | null) =>
          theirs === null
            ? 'This receipt is for another branch. Send to a till.'
            : ours === null
              ? `This receipt is for ${theirs}. Send to a till.`
              : `This receipt is for ${theirs}, not ${ours}. Send to a till.`,
      },
      not_found: {
        title: 'Not found',
        detail: 'We can’t find this receipt. Check the number, or send to a till.',
      },
      refunded: { title: 'Refunded', detail: 'This order was refunded. Send to a till.' },
    },
  },

  // ExitTools (Exit-F03, 6.4, EX-04–06).
  check: {
    band: {
      flagged: (n: number) => `Flagged · check ${String(n)} ${n === 1 ? 'item' : 'items'}`,
      ticked: (done: number, n: number) => `Flagged · ${String(done)} of ${String(n)} ticked`,
      random: 'Random full check',
      weight: 'Large basket · full check',
      large: (items: string) => `Large basket · ${items}`,
      mismatch: 'Record a mismatch',
    },
    title: 'Check these items',
    fullTitle: (done: number, n: number) => `Check every item · ${String(done)} of ${String(n)}`,
    others: 'Also on this receipt',
    othersSummary: (n: number) => `${String(n)} ${n === 1 ? 'item' : 'items'} · not flagged`,
    lookedForExtras: 'I looked for flagged-category items not on the receipt',
    mismatch: 'Mismatch',
    match: 'All match',
    noteLocked: 'All match unlocks when every flagged item is ticked.',
    noteFullRandom: 'Random checks can’t be skipped. All match unlocks when every line is ticked.',
    noteFullWeight:
      'The weight was outside tolerance, so every line is checked. All match unlocks when every line is ticked.',
    noteReady: 'Ready to record. Logged with your name and the time.',
  },
  weigh: {
    expected: 'Expected',
    range: (min: string, max: string) => `(${min} – ${max})`,
    inputLabel: 'Weight on the scale in kilograms',
    unit: 'kg',
    help: 'Put the whole basket on the exit scale and type the reading.',
    submit: 'Check weight',
    keys: { delete: 'Delete', decimal: 'Decimal point' },
    title: 'Weigh the basket',
    allowed: (min: string, max: string, tolerance: string) =>
      `Allowed ${min} – ${max} (±${tolerance})`,
    onScale: 'On the scale',
    typed: 'Typed in by hand',
    within: (delta: string) => `Within tolerance (${delta})`,
    outside: (delta: string) => `Outside tolerance (${delta}). Do a full item check.`,
    recordMatch: 'Record match',
    checkFlagged: 'Check flagged items',
    startFull: 'Start full check',
  },
  mismatch: {
    question: 'What’s wrong? Pick all that apply.',
    reasons: {
      extra_item: 'Item in the basket, not on the receipt',
      item_missing: 'Item on the receipt, not in the basket',
      wrong_item: 'A different item from the one on the receipt',
      weight_out_of_tolerance: 'Weight outside tolerance',
      other: 'Something else',
    },
    pickOne: 'Pick at least one reason.',
    notes: 'Notes for the manager',
    notesHint: 'What you found. Goes to the exit check log.',
    submit: 'Record mismatch and send to till',
    back: 'Back to checklist',
    tickFirst:
      'Tick every flagged item on the checklist first, so the log shows what you looked at.',
  },

  // Exit-F04 (D-16: no queue, checks pause).
  offline: {
    title: 'No connection. Checks are paused.',
    body: 'Receipts can only be checked online, so nobody can be cleared until the connection is back.',
    reconnectingTitle: 'Reconnecting…',
    reconnectingBody: 'Found a signal. Checking we can reach Skipa before you scan again.',
    untilTitle: 'Until it’s back',
    until: [
      'Don’t let baskets through without a check.',
      'Ask shoppers to wait a moment, or walk them to the customer service desk.',
      'A manager can look up the receipt on the dashboard there.',
    ],
    since: (time: string) =>
      `Offline since ${time}. Your manager is alerted if this phone stays offline for a minute. Reference EXIT-004.`,
    alerted: (time: string) =>
      `Your manager was alerted: this phone went offline at ${time}. Reference EXIT-004.`,
    reconnectingNote: 'Usually takes a few seconds.',
    retry: 'Try again',
  },

  // Exit-F01 shift summary (EX-06, RB-06).
  shift: {
    title: (first: string) => `Your shift, ${first}`,
    when: (day: string, from: string, to: string) => `${day} · ${from} – ${to}`,
    checks: 'Checks',
    perHour: (n: number) => `About ${String(n)} an hour`,
    firstHour: 'In your first hour',
    flagged: 'Flagged',
    share: (pct: number) => `${String(pct)}% of checks`,
    mismatches: 'Mismatches',
    sentToTill: 'All sent to a till',
    none: 'None',
    median: 'Median time',
    medianNote: 'Payment to exit',
    seconds: (s: number) => `${String(s)} s`,
    noMedian: '–',
    results: 'Results',
    breakdown: (clear: number, flagged: number, mismatches: number, invalid: number) =>
      `${String(clear)} clear · ${String(flagged)} flagged · ${String(mismatches)} ${mismatches === 1 ? 'mismatch' : 'mismatches'} · ${String(invalid)} invalid`,
    recorded: (n: number) =>
      n === 1 ? 'Your check is recorded' : `All ${String(n)} checks are recorded`,
    recordedBody: 'Each one reached the manager’s dashboard as you saved it.',
    handOver: 'Hand over to another checker',
    endShift: 'End shift and sign out',
    tour: 'Take the tour again',
    back: 'Back to scanning',
  },

  // SD-Tour ex-1…4 (D-22, EX-12).
  tour: {
    copy: {
      skip: 'Skip tour',
      back: 'Back',
      next: 'Next',
      done: 'Start checking',
      intro: 'Exit mode tour',
      counter: (step: number, total: number) => `${String(step)} of ${String(total)}`,
    },
    steps: [
      {
        title: 'Scan the receipt QR',
        body: 'Green: let them through. Yellow: check the flagged items. Orange stripes: mismatch, send to a till. Red: invalid receipt.',
      },
      {
        title: 'Code won’t scan?',
        body: 'Type the receipt number printed under the QR code instead. It checks the same way.',
      },
      {
        title: 'Your last check and shift',
        body: 'Always visible. If the bar at the top turns red, the phone is offline and checks pause until it’s back.',
      },
      {
        title: 'Hand over or end your shift',
        body: 'Every check is saved with your name. Tap here to hand over to the next checker or sign out.',
      },
    ],
  },

  notFound: {
    title: 'Nothing to check here',
    body: 'This page isn’t here. Head back and keep the line moving.',
    home: 'Back to scanning',
  },
  errors: {
    titles: {
      retry: 'That didn’t work',
      signIn: 'Please sign in again',
      offline: 'No connection · checks paused',
      server: 'Something went wrong on our side',
      notFound: 'We can’t find that',
      wait: 'Please wait',
      fixInput: 'Check and try again',
      forbidden: 'You can’t do that',
    },
    offline: 'Checks start again by themselves when the connection is back.',
    server: 'Try again. If it keeps happening, tell your manager this reference.',
  },
} as const;
