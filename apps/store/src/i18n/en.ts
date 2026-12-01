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
