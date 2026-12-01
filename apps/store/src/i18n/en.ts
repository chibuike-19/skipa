// All store-dashboard copy (brief §4, §16): plain English from the canvas content guide (F-Content).
export const en = {
  app: { name: 'Skipa for stores' },
  common: {
    tryAgain: 'Try again',
    goHome: 'Go to Live view',
    reference: 'Reference',
    signOut: 'Sign out',
  },
  // SD-Signin (RB-02, D-17): work email, then a 6-digit emailed code. No passwords.
  signIn: {
    product: 'for stores',
    pitch: 'Run self-checkout from one screen.',
    pitchBody:
      'Live shoppers, receipts, exit checks, refunds and support for every branch. Exit checkers: open exit mode on the store phone instead.',
    title: 'Sign in',
    body: 'We’ll email you a one-time code. No passwords.',
    emailLabel: 'Work email',
    emailHint: 'Use the email your head office added you with',
    sendCode: 'Email me a code',
    codeTitle: 'Check your email',
    codeBody: (to: string) => `We sent a 6-digit code to ${to}.`,
    codeLabel: '6-digit code',
    digit: (i: number) => `Digit ${String(i)}`,
    resendIn: (time: string) => `Didn’t get it? Resend in ${time}`,
    resend: 'Resend code',
    verify: 'Sign in',
    expiredTitle: 'That code has expired',
    expiredBody: 'Codes last 10 minutes. Send a new one and use it straight away.',
    sendNew: 'Email me a new code',
    changeEmail: 'Use a different email',
    note: 'Codes expire after 10 minutes. After 5 wrong codes, sign-in pauses for 15 minutes. No work email yet? Ask your head office admin to add you under Staff.',
    secondStep: 'This account needs a second sign-in step. Contact Skipa support.',
    ended: {
      title: 'Please sign in again',
      body: 'Your session ended. Anything you saved is still here.',
    },
  },
  // RB-03: an emailed invite opens sign-in with the address filled in.
  invite: {
    loading: 'Opening your invite…',
    welcome: (org: string, role: string) => `You’re invited to ${org} as ${role}.`,
    welcomeNoOrg: (role: string) => `You’re invited to the store dashboard as ${role}.`,
    exitTitle: 'This invite is for exit mode',
    exitBody: 'Open the link on the store phone at the exit.',
    askNew: 'Ask your head office admin to send you a new invite.',
    signInInstead: 'Go to sign-in',
  },
  roles: {
    exit_checker: 'Exit checker',
    store_manager: 'Store manager',
    head_office_admin: 'Head office admin',
    super_admin: 'Super admin',
    support_agent: 'Skipa support',
  },
  // DashNav sidebar-store (canvas order and words).
  nav: {
    label: 'Store dashboard',
    product: (org: string | null) => (org === null ? 'for stores' : `for ${org}`),
    live: 'Live view',
    receipts: 'Receipts',
    exitChecks: 'Exit checks',
    refunds: 'Refunds and disputes',
    support: 'Support inbox',
    analytics: 'Analytics',
    reconciliation: 'Reconciliation',
    catalogue: 'Catalogue',
    shoppers: 'Shoppers and stars',
    faqs: 'FAQs',
    staff: 'Staff',
    branding: 'Branding',
    settings: 'Settings',
    privacy: 'Data and privacy',
  },
  // DashNav topbar and branch menu; the name menu (SD-22) awaits the lead's sign-off.
  topBar: {
    chooseBranch: 'Choose branch',
    allBranches: 'All branches',
    allBranchesDetail: 'Combined view · head office',
    alerts: (n: number) =>
      n === 0 ? 'Notifications, nothing needs action' : `Notifications, ${String(n)} need action`,
    menuHint: 'account menu',
    notifications: 'Notification settings',
    signOut: 'Sign out',
  },
  // SD-Live (SD-01, SD-03, SD-04): exceptions first, then today's numbers; updates within 5 s.
  live: {
    title: 'Live view',
    sub: (where: string, day: string, time: string) =>
      `${where} · ${day} · ${time} WAT · updates live`,
    allBranches: (n: number) => `All ${String(n)} branches`,
    loading: 'Loading live view',
    needsAction: 'Needs action',
    needsActionNote: 'Oldest first · clears when handled',
    nothing: 'Nothing needs you right now',
    nothingBody: 'Mismatches, refund requests and late support tickets appear here as they happen.',
    cta: { open: 'Open', reply: 'Reply', review: 'Review', view: 'View' },
    age: {
      justNow: 'Just now',
      minutes: (m: number) => `${String(m)} min`,
      hours: (h: number, m: number) =>
        m === 0 ? `${String(h)} h` : `${String(h)} h ${String(m)} min`,
      days: (d: number) => (d === 1 ? 'Yesterday' : `${String(d)} days`),
    },
    kpi: {
      sales: (receipts: number) =>
        `Sales today · ${String(receipts)} ${receipts === 1 ? 'receipt' : 'receipts'}`,
      salesDef: 'Sum of Paid receipts since 00:00 WAT, minus refunds. Source: Skipa database.',
      shoppers: 'Shoppers in store',
      shoppersToday: (n: number) => `${String(n)} ${n === 1 ? 'visit' : 'visits'} today`,
      shoppersDef: 'Open sessions with activity in the last 10 minutes.',
      confirming: 'Payments confirming',
      confirmingDef: 'Orders in Pending state.',
      confirmingNone: 'None waiting',
      exits: (mismatches: number) =>
        `Exit checks · ${String(mismatches)} ${mismatches === 1 ? 'mismatch' : 'mismatches'}`,
      exitsDef: 'Exit checks recorded today.',
      exitPhones: (online: number, total: number) =>
        total === 0
          ? 'No exit phones signed in'
          : online === total
            ? `${String(total)} exit ${total === 1 ? 'phone' : 'phones'} online`
            : `${String(total - online)} of ${String(total)} exit phones offline`,
    },
    switchOff: 'Switch off Skipa',
    switchOn: 'Switch Skipa back on',
    offBanner: (branch: string, time: string) => `Skipa is off at ${branch} since ${time}`,
    offBannerNow: (branch: string) => `Skipa is off at ${branch}`,
    offBody: (by: string, reason: string) =>
      `Switched off by ${by} (reason: ${reason}). Shoppers are told to pay at the tills; payments already confirming will finish.`,
    offBodyShort: 'Shoppers are told to pay at the tills; payments already confirming will finish.',
    chooseBranch: 'Choose one branch in the top bar to switch Skipa off or on there.',
  },
  // The switch-off Overlay (SD-Settings, SD-03): a logged reason and a 1.5 s hold.
  switching: {
    offTitle: (branch: string) => `Switch off Skipa at ${branch}?`,
    offBody: 'Takes effect within 10 seconds. You can switch it back on at any time.',
    offPoints: (inStore: number, confirming: number) => [
      `${String(inStore)} ${inStore === 1 ? 'shopper' : 'shoppers'} in store will be told to pay at the tills.`,
      `${String(confirming)} ${confirming === 1 ? 'payment' : 'payments'} already confirming will finish normally.`,
      'New QR scans show “Skipa is off at this branch”.',
    ],
    reasonLabel: 'Reason (required, logged)',
    reasonPlaceholder: 'Choose a reason',
    offReasons: [
      'POS is down; can’t post sales',
      'Internet or Wi-Fi is down',
      'Payments aren’t confirming',
      'Not enough staff at the exit',
      'Other',
    ],
    onReasons: ['The problem is fixed', 'Other'],
    other: 'Other',
    otherLabel: 'Tell us what happened',
    keepOn: 'Keep it on',
    hold: 'Hold to switch off',
    holding: 'Keep holding…',
    holdNote: (who: string, time: string) =>
      `Press and hold for 1.5 seconds. Keyboard: hold Enter. Logged as ${who}, ${time}.`,
    onTitle: (branch: string) => `Switch Skipa back on at ${branch}?`,
    onBody: 'Shoppers can scan the entrance QR and pay with Skipa again straight away.',
    cancel: 'Cancel',
    confirmOn: 'Switch back on',
    doneOff: (branch: string) => `Skipa is off at ${branch}`,
    doneOn: (branch: string) => `Skipa is back on at ${branch}`,
  },
  // SD-Tour (D-22, SD-21): welcome + 6 steps over the real Live view, once per person.
  tour: {
    steps: [
      {
        title: (first: string) => `Welcome to your dashboard, ${first}`,
        body: (where: string) =>
          `This is where you watch Skipa shoppers, receipts and exit checks at ${where}, and sort out anything that needs you. Take a one-minute tour?`,
        next: 'Show me around',
        alt: 'Skip for now',
      },
      {
        title: 'Start with Needs action',
        body: 'Mismatches at the exit, refund requests and late support tickets land here, oldest first. Each one clears when it’s handled.',
      },
      {
        title: 'Today at a glance',
        body: 'Sales, shoppers in store, payments confirming and exit checks, updated every few seconds. Hover any number to see how it’s worked out.',
      },
      {
        title: 'Everything in one place',
        body: 'Receipts, exit checks, refunds and the support inbox. Red counts mean something is waiting for you.',
      },
      {
        title: 'Your branches',
        body: 'Switch between the branches you manage. Head office can also see all branches together.',
      },
      {
        title: 'Switch Skipa off in an emergency',
        body: 'If the POS or Wi-Fi goes down, switch Skipa off here. Shoppers are told to pay at the tills; payments already started finish.',
      },
      {
        title: 'Your account',
        body: 'Notifications, your sign-in and “Take the tour again” live under your name.',
        next: 'Finish',
      },
    ],
    copy: {
      skip: 'Skip tour',
      back: 'Back',
      next: 'Next',
      done: 'Done',
      intro: 'Quick tour · 1 minute',
      counter: (step: number, total: number) => `${String(step)} of ${String(total)}`,
    },
    again: 'Take the tour again',
  },
  // Refunds and disputes (Store-B05, SD-Refunds, AD-07, AD-08): the store decides, pays the shopper
  // back itself and records the payment. No fee-reversal line anywhere (AD-08).
  refunds: {
    title: 'Refunds and disputes',
    sub: (where: string) => `${where} · every decision and payment is logged`,
    loading: 'Loading refunds',
    tabsLabel: 'Refunds and disputes',
    tabs: {
      decide: 'To decide',
      headOffice: 'Waiting for head office',
      record: 'To record',
      chargebacks: 'Chargebacks',
    },
    intro: {
      decide:
        'Whole orders only. If you approve, the store pays the shopper back directly — usually at the customer service desk or by bank transfer — and records the payment under To record.',
      headOffice: 'Refunds above the branch limit need head office to approve or decline them.',
      headOfficeYours: 'Above the branch limit: these are yours to approve or decline.',
      record:
        'Approved refunds. Once the store has paid the shopper back, record how and when; the shopper then sees “Refund paid by the store”.',
    },
    columns: {
      requested: 'Requested',
      receipt: 'Receipt',
      amount: 'Amount',
      reason: 'Reason',
      status: 'Status',
      actions: 'Actions',
    },
    caption: (tab: string) => `Refunds · ${tab}`,
    waiting: (age: string) => `Waiting ${age}`,
    reasons: {
      charged_twice: 'Charged twice',
      wrong_price: 'Wrong price',
      item_missing: 'Item missing or damaged',
      changed_mind: 'Changed their mind',
      did_not_leave: 'Didn’t leave with the items',
      other: 'Something else',
    } as Record<string, string>,
    status: {
      requested: 'Refund requested',
      awaiting_head_office: 'Waiting for head office',
      approved: 'Approved · to pay back',
      declined: 'Declined',
      paid: 'Refund paid by the store',
    },
    approve: 'Approve',
    decline: 'Decline',
    record: 'Record payment',
    headOfficeDecides: 'Head office decides',
    empty: {
      decide: {
        title: 'No refunds to decide',
        body: 'Requests from shoppers appear here as they come in.',
      },
      headOffice: {
        title: 'Nothing waiting for head office',
        body: 'Refunds above the branch limit appear here.',
      },
      record: {
        title: 'Nothing to record',
        body: 'Approved refunds appear here until the payment is recorded.',
      },
    },
    done: {
      approved: (receipt: string) =>
        `Refund approved for ${receipt}. Pay the shopper back, then record it under To record.`,
      declined: (receipt: string) => `Refund declined for ${receipt}. The shopper has been told.`,
      recorded: (receipt: string) => `Refund payment recorded for ${receipt}.`,
    },
    approveDialog: {
      title: (amount: string) => `Approve a full refund of ${amount}?`,
      receipt: 'Receipt',
      reasonGiven: 'Reason given',
      shopperWords: 'Shopper’s words',
      requested: 'Requested',
      payBack: 'Paying back',
      payBackBody:
        'The store pays the shopper back directly — usually at the customer service desk or by bank transfer. Record the payment here once it’s done.',
      withinLimit: 'Within your limit',
      withinLimitBody: 'Store managers approve refunds up to the branch limit.',
      headOffice: 'Head office approval',
      headOfficeBody: 'This refund is above the branch limit.',
      note: 'Note',
      noteOptional: '(optional)',
      noteHint: 'Logged with the decision. The shopper doesn’t see it.',
      declineInstead: 'Decline…',
      confirm: (amount: string) => `Approve ${amount} refund`,
      logged: (who: string) => `Logged as ${who}.`,
    },
    declineDialog: {
      title: (receipt: string) => `Decline the refund for ${receipt}?`,
      body: (amount: string, reason: string) => `The shopper asked for ${amount} back: ${reason}.`,
      reason: 'Reason, sent to the shopper (required, logged)',
      reasonHint: 'The shopper sees this in the app and can reply through support.',
      reasonShort: 'Write at least 5 characters.',
      cancel: 'Cancel',
      confirm: 'Decline refund',
      logged: (who: string) => `Logged as ${who} with your reason.`,
    },
    recordPanel: {
      title: 'Record refund payment',
      intro: (amount: string) =>
        `Record how the store paid ${amount} back. The shopper then sees “Refund paid by the store”.`,
      method: 'How the store paid',
      methods: {
        cash: 'Cash',
        bank_transfer: 'Bank transfer',
        card_reversal: 'Card reversal at the till',
        other: 'Other',
      },
      paidAt: 'Date and time paid (WAT)',
      reference: 'Transfer reference',
      referenceOther: 'Reference',
      referenceOptional: '(optional)',
      referenceHint: 'From the bank’s transfer receipt.',
      note: 'Note',
      noteOptional: '(optional)',
      submit: 'Record payment',
      cancel: 'Cancel',
      close: 'Close panel',
      problems: {
        reference_required: 'Add the transfer reference.',
        paid_in_future: 'The payment can’t be later than now.',
        paid_before_request: 'The payment can’t be before the shopper asked for the refund.',
        no_date: 'Enter the date and time the store paid.',
      },
      logged: (who: string) => `Logged as ${who}.`,
    },
    chargebacks: {
      intro:
        'Skipa answers every chargeback through Paystack automatically, with the receipt and exit check log. You don’t need to act unless asked. Who pays follows the pilot agreement.',
      allBranches: 'Chargebacks for all your branches.',
      caption: 'Chargebacks',
      columns: {
        receipt: 'Receipt',
        amount: 'Amount',
        reason: 'Issuer’s reason',
        evidence: 'Evidence sent',
        due: 'Decision by',
        paidBy: 'If lost, paid by',
        status: 'Status',
      },
      evidenceAuto: (day: string) => `Auto, ${day}`,
      evidenceNotYet: 'Not yet',
      noReason: 'Not given',
      liability: { store: 'Store', skipa: 'Skipa' } as Record<string, string>,
      liabilityUnknown: '—',
      status: {
        open: 'Open',
        evidence_submitted: 'Evidence sent',
        awaiting_bank: 'With the bank',
        won: 'Chargeback won',
        lost: 'Chargeback lost',
        accepted: 'Accepted',
      },
      empty: { title: 'No chargebacks', body: 'Chargebacks from card issuers appear here.' },
    },
  },
  shell: {
    placeholder: 'This section is being built.',
  },
  notFound: {
    title: 'We can’t find that page',
    body: 'The link may be old. Use the menu to find what you need.',
  },
  errors: {
    titles: {
      retry: 'That didn’t work',
      signIn: 'Please sign in again',
      offline: 'You’re offline',
      server: 'Something went wrong on our side',
      notFound: 'We can’t find that',
      wait: 'Please wait',
      fixInput: 'Check and try again',
      forbidden: 'You can’t do that',
    },
    offline: 'Check your connection and try again.',
    server: 'Try again. If it keeps happening, contact Skipa support with this reference.',
  },
} as const;
