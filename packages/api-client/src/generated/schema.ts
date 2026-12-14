// Generated from api/openapi.v1.yaml by `pnpm api-client:gen` (openapi-typescript). Do not edit.
// A test fails when this file and the contract disagree.

export type paths = {
    "/health/live": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Process is up
         * @description PRD: NF-01.
         */
        get: operations["healthLive"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Database, queue and Paystack reachability
         * @description PRD: ER-09.
         */
        get: operations["healthReady"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/alerts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Platform alert centre (mirrors Telegram)
         * @description PRD: 14.4. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listPlatformAlerts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/alerts/{alertId}/acknowledge": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Acknowledge
         * @description PRD: 14.4. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["ackPlatformAlert"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/analytics/{report}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Platform analytics
         * @description PRD: 13.4. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["getPlatformReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/audit-log": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Every privileged action
         * @description PRD: RB-04, SA-07. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["getAuditLog"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/banks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Banks for a Paystack subaccount
         * @description PRD: PY-12. Auth: super_admin, support_agent (read).
         */
        get: operations["listBanks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/billing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Fee per store per month, deducted at settlement
         * @description PRD: SA-08, PY-13. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listBilling"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/branches/{branchId}/switch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Emergency switch a branch off/on
         * @description PRD: SA-05. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["adminSwitchBranch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/branding": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Every store’s published branding
         * @description PRD: BR-09. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listAllBranding"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/chargeback-reserve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Chargeback reserve balance and ledger
         * @description PRD: Decision 2026-11-24. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["getReserve"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/chargeback-reserve/entries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Top-up / recovery / adjustment entry
         * @description PRD: CS-04. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["addReserveEntry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/disputes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * All refunds and chargebacks, deadlines, liability
         * @description PRD: PY-09, 11.1. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listDisputes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/disputes/{disputeId}/evidence": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Re-send evidence manually (if automation failed)
         * @description PRD: PY-09. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["resubmitEvidence"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/errors": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Error counts and trends
         * @description PRD: ER-11. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listErrors"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/errors/{code}/latest": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The newest event of an error code
         * @description PRD: ER-11. Auth: super_admin, support_agent.
         */
        get: operations["getLatestError"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/errors/{code}/resolve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Mark an error code resolved in a release
         * @description PRD: ER-11. Auth: super_admin.
         */
        post: operations["resolveError"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/errors/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Session error rate, releases and browsers
         * @description PRD: ER-11, ER-12. Auth: super_admin, support_agent.
         */
        get: operations["getErrorsSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/exports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Export store, transaction or audit data (logged)
         * @description PRD: SA-07. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["createAdminExport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/exports/{exportId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Export status and download link (super admin)
         * @description PRD: SA-07. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["getAdminExport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/faqs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Platform FAQs
         * @description PRD: HP-02, HP-15. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listPlatformFaqs"];
        put?: never;
        /**
         * Add platform FAQ
         * @description PRD: HP-02. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["createPlatformFaq"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/faqs/{faqId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Edit platform FAQ
         * @description PRD: HP-02. Auth: super_admin (support_agent read-only where GET).
         */
        put: operations["updatePlatformFaq"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/feature-flags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Feature flags
         * @description PRD: SA-04. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listFlags"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/feature-flags/{flagKey}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Change a flag (logged)
         * @description PRD: SA-04, D-23. Auth: super_admin (support_agent read-only where GET).
         */
        patch: operations["updateFlag"];
        trace?: never;
    };
    "/v1/admin/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Service health (API, DB, queue, Paystack, POS, SMS, email, Telegram)
         * @description PRD: ER-09. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["getServiceHealth"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/loyalty": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Star rules
         * @description PRD: ST-02, ST-03, ST-10. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["getLoyalty"];
        /**
         * New star rules version
         * @description PRD: ST-02. Auth: super_admin (support_agent read-only where GET).
         */
        put: operations["saveLoyalty"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/orders/{orderId}/trace": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Check-in to payout on one screen
         * @description PRD: 11.3, SA-06. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["getOrderTrace"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organisations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Stores list
         * @description PRD: 11.1. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listOrganisations"];
        put?: never;
        /**
         * Add a store (head office invite sent)
         * @description PRD: 11.1. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["createOrganisation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organisations/{organisationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Store detail
         * @description PRD: 11.1, PO-09. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["getOrganisation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Edit store status / fee
         * @description PRD: 11.1, RB-04. Auth: super_admin (support_agent read-only where GET).
         */
        patch: operations["updateOrganisation"];
        trace?: never;
    };
    "/v1/admin/organisations/{organisationId}/branches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A store's branches
         * @description PRD: 11.1, SA-05. Auth: super_admin, support_agent (read).
         */
        get: operations["listAdminBranches"];
        put?: never;
        /**
         * Add a branch
         * @description PRD: 11.1. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["createBranch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organisations/{organisationId}/branding/reset": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Reset a store to Skipa default look
         * @description PRD: BR-09. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["resetBranding"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organisations/{organisationId}/onboarding": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Onboarding checklist
         * @description PRD: 11.1. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["getOnboarding"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organisations/{organisationId}/onboarding/{stepKey}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Mark a step
         * @description PRD: 11.1. Auth: super_admin (support_agent read-only where GET).
         */
        put: operations["updateOnboardingStep"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organisations/{organisationId}/plan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Pilot ↔ paid (switches baseline features and fee)
         * @description PRD: SA-09, CS-07. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["changePlan"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organisations/{organisationId}/pos-connection": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Set POS connector, mode, credentials and Skipa till
         * @description PRD: 12.1, 12.6. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["configurePos"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/organisations/{organisationId}/subaccount": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create/update the Paystack subaccount
         * @description PRD: PY-12. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["createSubaccount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/overview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Platform live totals and needs-action
         * @description PRD: SA-02, SA-06. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["getOverview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/personal-data-access": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Reason gate before viewing personal data (30-minute grant)
         * @description PRD: RB-05, SA-01. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["requestPersonalDataAccess"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/platform/switch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Whole-platform switch-off with typed confirmation
         * @description PRD: SA-05. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["platformSwitch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/receivables": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Amounts stores owe Skipa (lost chargebacks)
         * @description PRD: 8.4. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listReceivables"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/receivables/{organisationId}/payments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Record a store's payment of its chargeback balance
         * @description PRD: AD-09, CS-04, 8.4. Auth: super_admin.
         */
        post: operations["recordReceivablePayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/reconciliation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Match status per store
         * @description PRD: 11.1, PO-07. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listPlatformRecon"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/reconciliation/items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Unmatched items across stores
         * @description PRD: 12.4, 11.1. Auth: super_admin, support_agent.
         */
        get: operations["listAdminReconItems"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/reconciliation/run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Match a past day again now
         * @description PRD: PO-07. Auth: super_admin.
         */
        post: operations["runPlatformRecon"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/refunds": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Refunds across stores
         * @description PRD: 8.4, 11.1. Auth: super_admin, support_agent.
         */
        get: operations["listAdminRefunds"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Defaults and timeouts
         * @description PRD: 11.1. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["getPlatformSettings"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Change defaults (logged)
         * @description PRD: CS-06. Auth: super_admin (support_agent read-only where GET).
         */
        patch: operations["updatePlatformSettings"];
        trace?: never;
    };
    "/v1/admin/shoppers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Search by phone or receipt number (masked without a grant)
         * @description PRD: 11.1, RB-05. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["searchShoppers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/shoppers/{shopperId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Shopper detail (requires X-Skipa-Access-Grant for unmasked data)
         * @description PRD: RB-05. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["getShopper"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/shoppers/{shopperId}/orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A shopper's receipts across stores
         * @description PRD: RB-05, 11.1. Auth: super_admin, support_agent, with a personal data access grant for this shopper (X-Skipa-Access-Grant).
         */
        get: operations["listShopperOrders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/shoppers/{shopperId}/suspend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Suspend an abusive account
         * @description PRD: 11.1. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["suspendShopper"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/standard-categories": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Standard category list
         * @description PRD: 7.2. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listStandardCategories"];
        put?: never;
        /**
         * Add a standard category (no code change)
         * @description PRD: 7.2. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["createStandardCategory"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/standard-categories/{categoryId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Change or retire a standard category
         * @description PRD: 7.2. Auth: super_admin.
         */
        patch: operations["updateStandardCategory"];
        trace?: never;
    };
    "/v1/admin/support/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Support figures across stores
         * @description PRD: HP-12, HP-15, 11.1. Auth: super_admin, support_agent.
         */
        get: operations["getSupportSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/support/tickets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * All tickets, response times, escalations
         * @description PRD: 11.1, HP-13. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listAllTickets"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/support/tickets/{ticketId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A ticket with its thread
         * @description PRD: HP-13, 11.1. Auth: super_admin, support_agent.
         */
        get: operations["getAdminTicket"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * SMS/email/Telegram templates
         * @description PRD: NT-03. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listTemplates"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/templates/{templateKey}/{channel}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * New template version
         * @description PRD: NT-03. Auth: super_admin (support_agent read-only where GET).
         */
        put: operations["saveTemplate"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/transactions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Every order with state, Paystack ref, POS status
         * @description PRD: 11.1. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listTransactions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * All users, roles, invite status, sessions
         * @description PRD: 11.1. Auth: super_admin (support_agent read-only where GET).
         */
        get: operations["listUsers"];
        put?: never;
        /**
         * Invite a Skipa team member
         * @description PRD: SA-01, AD-06.3. Auth: super_admin.
         */
        post: operations["inviteSkipaTeamMember"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users/{userId}/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Sign someone out everywhere
         * @description PRD: RB-04, SA-01. Auth: super_admin.
         */
        delete: operations["endUserSessions"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Counts for the users tabs
         * @description PRD: SA-01. Auth: super_admin, support_agent.
         */
        get: operations["getUserSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/view-as": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Read-only "view as store" token (logged)
         * @description PRD: SA-03. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["startViewAs"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/hand-over": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * End this exit checker shift; next checker signs in
         * @description PRD: RB-06, EX-06. Auth: exit_checker session bound to a branch.
         */
        post: operations["handOver"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/invites/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read a staff invite before signing in
         * @description PRD: RB-03, NF-28.
         */
        get: operations["getInvite"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/otp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Send a one-time code (SMS to shoppers, email to staff)
         * @description PRD: RB-02, SH-06, SH-08, NF-11. Auth: device token. Rate limit: 5/15min per destination, 20/h per IP.
         */
        post: operations["requestOtp"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/otp/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Verify a code. Shopper sign-in and staff sign-in return a session; shopper registration returns a registration token
         * @description PRD: RB-02, RB-06, SA-01, AUTH-003. Auth: device token. Rate limit: 5 attempts per challenge.
         */
        post: operations["verifyOtp"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Complete shopper registration with consent
         * @description PRD: SH-06, SH-07, NF-15, ST-07. Auth: device token.
         */
        post: operations["registerShopper"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/second-step": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * TOTP second step for super admins (flag superadmin_second_step)
         * @description PRD: SA-01, D-23. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["verifySecondStep"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/second-step/enrol": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Start TOTP enrolment (flag on)
         * @description PRD: SA-01. Auth: super_admin (support_agent read-only where GET).
         */
        post: operations["enrolSecondStep"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Current session and identity
         * @description PRD: RB-01. Auth: device, shopper or staff.
         */
        get: operations["getSession"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Active sessions for the signed-in user
         * @description PRD: SD-22. Auth: any staff session.
         */
        get: operations["listMySessions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/sessions/{sessionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Sign out another of my sessions
         * @description PRD: SD-22. Auth: any staff session.
         */
        delete: operations["revokeMySession"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/sign-out": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Revoke the current session
         * @description PRD: RB-06. Auth: device, shopper or staff.
         */
        post: operations["signOut"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/branches/{branchId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Store page and branding for one branch
         * @description PRD: SH-26, BR-01, BR-07. Auth: device token.
         */
        get: operations["getBranchPublic"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/branches/{branchId}/catalogue": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Compact product list for offline scanning (ETag, gzip)
         * @description PRD: SH-10, SH-11, SH-12, PO-01. Auth: guest device token or shopper session.
         */
        get: operations["getCatalogue"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/check-ins": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Scan an entrance QR: open a shopping session at that branch
         * @description PRD: SH-01, SH-02, NF-05. Auth: guest device token or shopper session.
         */
        post: operations["checkIn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/devices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Register a device and receive a signed device token
         * @description PRD: IR-06, SH-05.
         */
        post: operations["registerDevice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Batch of client analytics events (standard properties added server-side)
         * @description PRD: AN-01, AN-02, AN-03. Auth: device token (shopper app) or a staff session (exit, store and admin apps). Event names and properties must be in the tracking plan (packages/contracts events.ts). Rate limit: 60 batches/min per device or user.
         */
        post: operations["ingestEvents"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/exit/checks/{checkId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * An open flagged check at this branch, as the lookup returned it (resume after a reload)
         * @description PRD: EX-02, EX-06, 6.5. Auth: exit_checker session bound to a branch. Completed, abandoned or other-branch checks: 404 EXIT-003.
         */
        get: operations["getExitCheck"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/exit/checks/{checkId}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Record match or mismatch (all flagged items must be ticked)
         * @description PRD: EX-06, 6.5. Auth: exit_checker session bound to a branch.
         */
        post: operations["completeCheck"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/exit/checks/{checkId}/weight": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Typed basket weight; compared with expected ±tolerance
         * @description PRD: EX-04, EX-05. Auth: exit_checker session bound to a branch.
         */
        post: operations["recordWeight"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/exit/heartbeat": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Exit device heartbeat every 15 s
         * @description PRD: NF-26, EX-10. Auth: exit_checker session bound to a branch.
         */
        post: operations["exitHeartbeat"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/exit/lookups": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Scan or type a receipt; server validates, applies flagging rules and records a clear check in one step
         * @description PRD: EX-01, EX-02, EX-03, EX-07, SH-23, CS-02. Auth: exit_checker session bound to a branch. Rate limit: 120/min per device.
         */
        post: operations["exitLookup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/exit/shift-summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * This checker’s shift summary
         * @description PRD: EX-06. Auth: exit_checker session bound to a branch.
         */
        get: operations["shiftSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/exports/{exportId}/download": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Download a finished export (link valid 24 hours)
         * @description PRD: SD-05, SA-07. The file itself, as an attachment; `Export.downloadUrl` points here. Auth: the store staff of its store (head office, or managers for exports they asked for), or the Skipa team for platform exports.
         */
        get: operations["downloadExport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/help/faqs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Suggested questions for this screen and order state
         * @description PRD: HP-01, HP-02, HP-03, HP-15. Auth: device token.
         */
        get: operations["listSuggestedFaqs"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/help/match": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Match a typed question to an FAQ; offers support when unsure
         * @description PRD: HP-01, HP-04, HP-05. Auth: device token.
         */
        post: operations["matchFaq"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/help/questions/{questionId}/feedback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Say whether a help chat answer helped
         * @description PRD: HP-15. Auth: device token (the device that asked).
         */
        post: operations["sendHelpFeedback"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Shopper profile
         * @description PRD: SH-28, ST-08. Auth: registered shopper session.
         */
        get: operations["getMe"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update name, email, avatar, receipt email opt-in, marketing consent
         * @description PRD: SH-07, SH-29. Auth: registered shopper session.
         */
        patch: operations["updateMe"];
        trace?: never;
    };
    "/v1/me/data-requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * My data requests
         * @description PRD: NF-16. Auth: registered shopper session.
         */
        get: operations["listDataRequests"];
        put?: never;
        /**
         * Export or delete my data
         * @description PRD: NF-16. Auth: registered shopper session.
         */
        post: operations["createDataRequest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/data-requests/{requestId}/download": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Download my data (link valid 7 days)
         * @description PRD: NF-16. The finished export of a data request, as a JSON attachment; `DataRequest.downloadUrl` points here. Auth: registered shopper session (the shopper who asked).
         */
        get: operations["downloadDataRequest"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/notification-preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * My alert channels (dashboard, email)
         * @description PRD: NT-04. Auth: any staff session.
         */
        get: operations["getNotificationPrefs"];
        /**
         * Set non-critical alert channels
         * @description PRD: NT-04. Auth: any staff session.
         */
        put: operations["setNotificationPrefs"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/receipts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Receipts across stores (registered) or on this device (guest)
         * @description PRD: SH-21, SH-30. Auth: guest device token or shopper session.
         */
        get: operations["listMyReceipts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/refunds/{refundId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Refund status
         * @description PRD: SH-32. Auth: guest device token or shopper session.
         */
        get: operations["getMyRefund"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/stars": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Stars total, per store and history
         * @description PRD: ST-04, ST-08. Auth: registered shopper session.
         */
        get: operations["getStars"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/support/tickets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Support tab: conversations with every store
         * @description PRD: SH-27, D-12. Auth: guest device token or shopper session.
         */
        get: operations["listMyTickets"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/visited-stores": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Store switcher list
         * @description PRD: SH-30, D-14. Auth: registered shopper session.
         */
        get: operations["listVisitedStores"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/monitoring/tunnel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sentry SDK envelope tunnel to GlitchTip (keeps request IDs, avoids blockers)
         * @description PRD: ER-01, ER-02.
         */
        post: operations["sentryTunnel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create an order from the cart (prices re-checked; 409 PRICE_CHANGED)
         * @description PRD: PY-01, SH-16, CS-01, CS-03. Auth: guest device token or shopper session.
         */
        post: operations["createOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/orders/{orderId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Order with server-confirmed status (polling fallback for the pending screen)
         * @description PRD: SH-18, SH-19, HP-04. Auth: guest device token or shopper session.
         */
        get: operations["getOrder"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/orders/{orderId}/payment-attempts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Initialise a Paystack transaction on the store subaccount
         * @description PRD: SH-17, PY-01, PY-12. Auth: guest device token or shopper session.
         */
        post: operations["startPayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/orders/{orderId}/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Ask the server to verify now (after the popup closes). Never trusted as success on its own
         * @description PRD: PY-02, PY-03. Auth: guest device token or shopper session. Rate limit: 1 per 5 s per order.
         */
        post: operations["nudgeVerify"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/payments/return": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Redirect target after Paystack redirect checkout; redirects to the pending screen
         * @description PRD: SH-17, Q09.
         */
        get: operations["paymentReturn"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/receipts/{receiptId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Receipt with exit QR status
         * @description PRD: SH-20, SH-23, PY-06. Auth: guest device token or shopper session.
         */
        get: operations["getReceipt"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/receipts/{receiptId}/email": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Email this receipt (app + email; no SMS)
         * @description PRD: SH-21, NT-06. Auth: guest device token or shopper session.
         */
        post: operations["emailReceipt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/receipts/{receiptId}/rating": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 1–5 rating after exit
         * @description PRD: SH-24. Auth: guest device token or shopper session.
         */
        post: operations["rateVisit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/receipts/{receiptId}/refund-requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Request a whole-order refund (paid by the store outside Skipa)
         * @description PRD: SH-22, SH-32, PY-07, NT-02. Auth: guest device token or shopper session.
         */
        post: operations["requestRefund"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/sessions/{sessionId}/cart": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Cart snapshot from the phone; returns server prices and limits
         * @description PRD: SH-14, SH-15, SH-16, CART-004. Auth: guest device token or shopper session.
         */
        put: operations["syncCart"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/sessions/{sessionId}/end": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Shopper leaves without paying
         * @description PRD: SH-03. Auth: guest device token or shopper session.
         */
        post: operations["endSession"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/sessions/{sessionId}/unknown-barcodes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Batch of not-found / not-included scans (offline outbox)
         * @description PRD: SH-12, SH-13. Auth: guest device token or shopper session.
         */
        post: operations["reportUnknownBarcodes"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/admin-access-log": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Super admin views of this store’s personal data
         * @description PRD: RB-05, RB-07. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getAdminAccessLog"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/alerts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Needs-action list and alert centre
         * @description PRD: SD-01, 9. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listStoreAlerts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/alerts/{alertId}/acknowledge": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Acknowledge an alert
         * @description PRD: 9. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["ackStoreAlert"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/analytics/{report}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Store analytics report from our database
         * @description PRD: 13.3, AN-08, AN-09, AN-10. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getStoreReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/audit-log": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read-only store audit log (head office)
         * @description PRD: RB-07, SD-20. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getStoreAuditLog"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/baselines": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 3-month baseline for a category (pilot plan only)
         * @description PRD: CT-08, D-21. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["recordBaseline"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/branches/{branchId}/categories/{categoryId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Switch a category on/off at a branch
         * @description PRD: CT-01, CT-08, CT-09. Auth: store_manager or head_office_admin (branch-scoped).
         */
        put: operations["toggleBranchCategory"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/branches/{branchId}/payment-channels": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Each payment channel in the last 7 days: how often it works and its share
         * @description PRD: PY-11. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getPaymentChannelStats"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/branches/{branchId}/qr-codes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Entrance QR codes and scans
         * @description PRD: SD-08. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listQrCodes"];
        put?: never;
        /**
         * Add a QR location
         * @description PRD: SD-08. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["createQrCode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/branches/{branchId}/settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Flagging rules, random rate, limits, channels
         * @description PRD: CS-06, SD-23. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getBranchSettings"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Change settings (logged with before/after and reason)
         * @description PRD: EX-11, PY-11, RB-04. Auth: store_manager or head_office_admin (branch-scoped).
         */
        patch: operations["updateBranchSettings"];
        trace?: never;
    };
    "/v1/store/branches/{branchId}/switch-off": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Switch Skipa off at a branch (press-and-hold + reason)
         * @description PRD: SD-03. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["switchOffBranch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/branches/{branchId}/switch-on": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Switch Skipa back on
         * @description PRD: SD-03. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["switchOnBranch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/branding": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Published and draft branding
         * @description PRD: BR-01..09. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getBranding"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/branding/assets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Upload logo/cover (compressed server-side to ≤50 KB / ≤150 KB)
         * @description PRD: BR-05. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["uploadBrandAsset"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/branding/draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Save draft; returns contrast report and preview tokens
         * @description PRD: BR-02, BR-04. Auth: store_manager or head_office_admin (branch-scoped).
         */
        put: operations["saveBrandingDraft"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/branding/publish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Publish draft (blocked if contrast fails)
         * @description PRD: BR-03, BR-04, BR-09. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["publishBranding"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/branding/versions/{versionId}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Restore a previous version as the draft
         * @description PRD: BR-03. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["restoreBranding"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/categories": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Categories with per-branch status and readiness
         * @description PRD: CT-01, CT-06. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listCategories"];
        put?: never;
        /**
         * Create a custom category (check level floor computed)
         * @description PRD: CT-02, CT-03. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["createCustomCategory"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/categories/{categoryId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Rename, change products or raise check level
         * @description PRD: CT-02, CT-03, CT-09. Auth: store_manager or head_office_admin (branch-scoped).
         */
        patch: operations["updateCategory"];
        trace?: never;
    };
    "/v1/store/data-requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Shopper data requests for this store
         * @description PRD: NF-16. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listStoreDataRequests"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/disputes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Chargebacks and their deadlines
         * @description PRD: PY-09. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listStoreDisputes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/exit-checks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Exit check log
         * @description PRD: EX-06, SD-05. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listExitChecks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/exit-checks/{checkId}/resolve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Mark an exit mismatch resolved, with what was done
         * @description PRD: EX-06, SD-05. Auth: store_manager (their branches) or head_office_admin. Only a check whose result is mismatch, once; closes its EXIT-006 alert under Needs action. Logged in the audit log.
         */
        post: operations["resolveExitMismatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/exit-checks/signals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Unusual checker patterns (signals only)
         * @description PRD: EX-08. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listCheckerSignals"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/exit-checks/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Figures for the exit log over a period, in total and per checker
         * @description PRD: EX-06, EX-08, SD-05. Auth: store_manager or head_office_admin (branch-scoped). Counts every check that listExitChecks would page through for the same branch and period.
         */
        get: operations["getExitLogSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/exports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The store's exports: when, who, what, rows, format, and whether the link still works
         * @description PRD: SD-05, RB-07. Auth: store_manager (their own) or head_office_admin (all).
         */
        get: operations["listStoreExports"];
        put?: never;
        /**
         * CSV/Excel export (async, logged)
         * @description PRD: SD-05. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["createExport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/exports/{exportId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Export status and download link
         * @description PRD: SD-05. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getExport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/faqs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Store FAQs used by the chatbot
         * @description PRD: HP-02. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listStoreFaqs"];
        put?: never;
        /**
         * Add a store FAQ
         * @description PRD: HP-02. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["createStoreFaq"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/faqs/{faqId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Edit a store FAQ
         * @description PRD: HP-02. Auth: store_manager or head_office_admin (branch-scoped).
         */
        put: operations["updateStoreFaq"];
        post?: never;
        /**
         * Remove a store FAQ
         * @description PRD: HP-02. Auth: store_manager or head_office_admin (branch-scoped).
         */
        delete: operations["deleteStoreFaq"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/faqs/match": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Try the help chat: how it would answer, recording nothing
         * @description PRD: HP-02, HP-15. Auth: store_manager or head_office_admin.
         */
        post: operations["testFaqMatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/faqs/unmatched": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Questions the help chat couldn't match
         * @description PRD: HP-02, HP-15. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listUnmatchedQuestions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/live": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Live view snapshot (then SSE updates)
         * @description PRD: SD-01, SD-04. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getLive"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/live/activity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Recent activity for the live feed
         * @description PRD: SD-01, SD-04. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listLiveActivity"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/live/shoppers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Shoppers in the store now
         * @description PRD: SD-01. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listShoppersNow"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/loss-counts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Weekly loss per category from stock counts
         * @description PRD: SD-07, 2.4. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["recordLossCount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/loss-report": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Weekly loss vs baseline (pilot plan only)
         * @description PRD: SD-07, D-21. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getLossReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/payouts/{date}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Payout report: sales, Paystack fees, Skipa fee, chargebacks, payout
         * @description PRD: PO-08, PY-13. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getPayoutReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/pos-files/{posFileId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * An uploaded file and, once processed, its result
         * @description PRD: CT-07. Auth: store_manager or head_office_admin.
         */
        get: operations["getPosFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/pos/files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * File-mode files to download/upload
         * @description PRD: 12.1. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listPosFiles"];
        put?: never;
        /**
         * Upload a product file (file mode)
         * @description PRD: 12.1, PO-02. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["uploadPosFile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/pos/files/{fileId}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Confirm a sales file was imported into the POS
         * @description PRD: PO-03. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["confirmPosFile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/pos/files/{fileId}/download": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Download a file (the sales, shift-close or an uploaded product file)
         * @description PRD: 12.1, PO-03, PO-06. The file itself, as an attachment; `PosFile.downloadUrl` points here. The first download of a generated file marks it downloaded. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["downloadPosFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/pos/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * POS integration health
         * @description PRD: PO-09. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getPosHealth"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/products": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Products with readiness and branch prices
         * @description PRD: CT-04, CT-06, PO-10. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listProducts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/products/{productId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Extra checks, sold through Skipa (till-only), weight
         * @description PRD: CT-04, CT-07, CT-09. Auth: store_manager or head_office_admin (branch-scoped).
         */
        patch: operations["updateProduct"];
        trace?: never;
    };
    "/v1/store/products/weights-import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Upload a CSV of barcode,weight_grams
         * @description PRD: CT-07. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["importWeights"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/qr-codes/{qrCodeId}/sign": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * What the printed sign shows, for a preview
         * @description PRD: SD-08, BR-01. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getQrSign"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/qr-codes/{qrCodeId}/sign.pdf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Printable A4 sign (store branding, standard QR)
         * @description PRD: SD-08, BR-01. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["qrSignPdf"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/receipts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Receipts, searchable and filterable
         * @description PRD: SD-05, 10.1. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listReceipts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/receipts/{receiptId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Receipt detail: items, payment, exit check, refund/dispute, timeline
         * @description PRD: SD-02, CS-01. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getReceiptTrace"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/reconciliation/days": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Daily three-way match
         * @description PRD: PO-07. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listReconDays"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/reconciliation/items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Unmatched items with cause
         * @description PRD: PO-07. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listReconItems"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/reconciliation/items/{itemId}/resolve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Resolve manually with a reason (logged)
         * @description PRD: 12.4, RB-04. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["resolveReconItem"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/reconciliation/items/{itemId}/retry": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Retry a failed POS posting now
         * @description PRD: PO-05. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["retryPosting"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/reconciliation/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Matched first time over 30 days, open items, and Skipa fees this month
         * @description PRD: PO-07, PO-08. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getReconSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/refunds": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Refunds to decide, record, or waiting for head office
         * @description PRD: PY-07, PY-08. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listRefunds"];
        put?: never;
        /**
         * Store-initiated whole-order refund (e.g. from a ticket)
         * @description PRD: PY-07, HP-11. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["createStoreRefund"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/refunds/{refundId}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Approve (head office required above threshold)
         * @description PRD: PY-07, PY-08, RB-04. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["approveRefund"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/refunds/{refundId}/decline": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Decline with a reason
         * @description PRD: PY-07, RB-04. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["declineRefund"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/refunds/{refundId}/payment": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Record that the store paid the shopper outside Skipa (method, date, reference)
         * @description PRD: PY-07, PY-10, ST-06, RB-04. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["recordRefundPayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/shift-close/{date}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Skipa till shift-close report
         * @description PRD: PO-06. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getShiftClose"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/shoppers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Consenting registered shoppers, visits and stars
         * @description PRD: ST-09, Q12. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listStoreShoppers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/staff": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Staff, invites and sessions
         * @description PRD: RB-01, RB-03. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listStaff"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/staff/{userId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Remove a staff member
         * @description PRD: RB-03. Auth: store_manager or head_office_admin (branch-scoped).
         */
        delete: operations["removeStaff"];
        options?: never;
        head?: never;
        /**
         * Suspend/reactivate, change role or branches (immediate effect)
         * @description PRD: RB-03, RB-04. Auth: store_manager or head_office_admin (branch-scoped).
         */
        patch: operations["updateStaff"];
        trace?: never;
    };
    "/v1/store/staff/{userId}/invite": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Cancel a pending invite
         * @description PRD: RB-03. Auth: store_manager or head_office_admin (branch-scoped).
         */
        delete: operations["cancelInvite"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/staff/{userId}/invite/resend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Resend a pending invite
         * @description PRD: RB-03. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["resendInvite"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/staff/{userId}/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A staff member's signed-in devices
         * @description PRD: RB-03, RB-04. Auth: head_office_admin, or a store_manager for the staff they manage.
         */
        get: operations["listStaffSessions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/staff/{userId}/sessions/{sessionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Sign one device out without suspending the person
         * @description PRD: RB-03, RB-04. Auth: head_office_admin, or a store_manager for the staff they manage.
         */
        delete: operations["endStaffSession"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/staff/invites": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Invite by email (all roles, incl. exit checkers)
         * @description PRD: RB-03, 3.2, NF-28. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["inviteStaff"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/support/tickets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Support inbox
         * @description PRD: HP-10, HP-12. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["listInbox"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/store/support/tickets/{ticketId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Ticket with attached order and payment context
         * @description PRD: HP-08. Auth: store_manager or head_office_admin (branch-scoped).
         */
        get: operations["getInboxTicket"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Change status
         * @description PRD: HP-11. Auth: store_manager or head_office_admin (branch-scoped).
         */
        patch: operations["updateTicket"];
        trace?: never;
    };
    "/v1/store/support/tickets/{ticketId}/escalate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Escalate a platform fault to Skipa
         * @description PRD: HP-13. Auth: store_manager or head_office_admin (branch-scoped).
         */
        post: operations["escalateTicket"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/stores": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Search stores by name or area; distance is computed on the phone
         * @description PRD: SH-26, D-11, NF-29. Auth: device token.
         */
        get: operations["searchStores"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Server-sent events for the caller’s channels (order, ticket, branch, platform)
         * @description PRD: SD-01, EX-10, SA-02. Auth: device (header or `ticket`), shopper or staff.
         */
        get: operations["stream"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/stream/tickets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A one-minute ticket for a guest device to open the event stream
         * @description PRD: SH-18, SD-01. Auth: device. EventSource cannot send headers, so a guest swaps its device token for a ticket and opens GET /v1/stream?ticket=…. The ticket is short-lived so it is harmless in a URL; signed-in shoppers and staff use their cookie instead.
         */
        post: operations["createStreamTicket"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/support/tickets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Message store support with order details attached
         * @description PRD: HP-07, HP-08, HP-09, NT-02. Auth: guest device token or shopper session.
         */
        post: operations["createTicket"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/support/tickets/{ticketId}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Messages in a ticket (shopper or store)
         * @description PRD: HP-11. Auth: device, shopper or staff.
         */
        get: operations["listTicketMessages"];
        put?: never;
        /**
         * Reply in a ticket (shopper or store; internal notes store-only)
         * @description PRD: HP-11. Auth: device, shopper or staff.
         */
        post: operations["postTicketMessage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/support/tickets/{ticketId}/rating": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Rate support after resolution
         * @description PRD: HP-14. Auth: guest device token or shopper session.
         */
        post: operations["rateSupport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/tours/{tourKey}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Tour seen/skipped/completed (device or staff user)
         * @description PRD: SH-31, SD-21, EX-12. Auth: device, shopper or staff.
         */
        put: operations["saveTourProgress"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/webhooks/paystack": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Paystack events (x-paystack-signature HMAC-SHA512)
         * @description PRD: PY-02, PY-04, PY-09, NF-09.
         */
        post: operations["paystackWebhook"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/webhooks/pos/{connectorKey}/{organisationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * POS price/stock push (connector-specific signature)
         * @description PRD: PO-02.
         */
        post: operations["posPush"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/webhooks/resend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Resend delivery/bounce events (Svix signature)
         * @description PRD: NT-06.
         */
        post: operations["emailEvents"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/webhooks/sms/{provider}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * SMS delivery report (Africa’s Talking / Termii)
         * @description PRD: NT-05, NOTIF-002.
         */
        post: operations["smsDeliveryReport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
};
export type webhooks = Record<string, never>;
export type components = {
    schemas: {
        AdminAccessEntry: {
            adminName: string;
            /** Format: date-time */
            grantedAt: string;
            /** Format: uuid */
            id: string;
            reason: string;
            subjectLabel?: string | null;
            subjectType?: string;
        };
        AdminBranch: {
            area: string;
            city: string;
            code: string;
            /** Format: uuid */
            id: string;
            name: string;
            /** @enum {string} */
            skipaStatus: "on" | "off";
            /** @enum {string} */
            status: "onboarding" | "live" | "paused" | "ended";
            switchedOffAt: string | null;
            switchedOffReason: string | null;
        };
        AdminTicketDetail: {
            /** @description Internal notes included. */
            messages: components["schemas"]["TicketMessage"][];
            ticket: components["schemas"]["Ticket"];
        };
        Alert: {
            body: string;
            branchId?: string | null;
            branchName?: string | null;
            code: string;
            /** Format: date-time */
            firstSeenAt: string;
            /** Format: uuid */
            id: string;
            /** Format: date-time */
            lastSeenAt?: string;
            linkPath?: string | null;
            occurrences?: number;
            /** @enum {string} */
            severity: "critical" | "high" | "medium" | "low" | "store";
            /** @enum {string} */
            status: "open" | "acknowledged" | "resolved";
            title: string;
        };
        AuditEntry: {
            action: string;
            actorName: string;
            actorRole: string;
            after?: Record<string, never> | null;
            before?: Record<string, never> | null;
            branchId?: string | null;
            /** Format: uuid */
            id: string;
            ip?: string | null;
            /** Format: date-time */
            occurredAt: string;
            organisationName?: string | null;
            reason?: string | null;
            targetId?: string | null;
            targetType: string;
        };
        Bank: {
            /** @description Paystack bank code, for SubaccountCreate.bankCode. */
            code: string;
            name: string;
        };
        Baseline: {
            agreedMarginBps?: number;
            /** Format: uuid */
            branchId: string;
            /** Format: uuid */
            categoryId: string;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            lossKobo: number;
            /** Format: date */
            periodEnd: string;
            /** Format: date */
            periodStart: string;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            salesKobo: number;
        };
        BillingStatement: {
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            feeExpectedKobo: number;
            feeRateBps: number;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            feeSplitByPaystackKobo: number;
            /** Format: date */
            month: string;
            /** Format: uuid */
            organisationId: string;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            settledSalesKobo: number;
            /** @enum {string} */
            status: "matched" | "mismatch" | "pilot_no_fee";
            storeName?: string;
        };
        BranchCategoryToggle: {
            active: boolean;
            reason: string;
        };
        BranchCreate: {
            addressLine: string;
            area: string;
            city?: string;
            code: string;
            latitude?: number;
            longitude?: number;
            name: string;
            openingHours?: Record<string, never>;
            phone?: string;
        };
        BranchPublic: {
            address?: string;
            area: string;
            /** Format: uuid */
            branchId: string;
            branchName: string;
            brand: components["schemas"]["BrandTokens"];
            latitude?: number | null;
            longitude?: number | null;
            openingHours?: Record<string, never>;
            /** Format: uuid */
            organisationId: string;
            phone?: string;
            serviceDesk?: string;
            /** @enum {string} */
            skipaStatus: "on" | "off" | "payments_unavailable";
            storeName: string;
        };
        BranchSettings: {
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            basketValueThresholdKobo?: number;
            cartMaxItems?: number;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            cartMaxValueKobo?: number;
            channelCardEnabled?: boolean;
            channelTransferEnabled?: boolean;
            channelUssdEnabled?: boolean;
            exitSessionIdleHours?: number;
            exitWindowMinutes?: number;
            largeBasketItems?: number;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            priceThresholdKobo?: number;
            /** @enum {integer} */
            randomCheckRatePct?: 1 | 2 | 5 | 10 | 15 | 20;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            refundHeadOfficeThresholdKobo?: number;
            ruleBasketValueEnabled?: boolean;
            ruleExtraChecksEnabled?: boolean;
            ruleItemCountEnabled?: boolean;
            rulePreviousMismatchEnabled?: boolean;
            rulePriceThresholdEnabled?: boolean;
            sessionTimeoutMinutes?: number;
            stalePriceHours?: number;
            supportFirstReplyMinutes?: number;
            weightToleranceBps?: number;
        };
        BrandImage: {
            assetId: string | null;
            bytes: number | null;
            /** @description As uploaded; null for older images. */
            fileName: string | null;
            url: string;
        };
        BrandingDraft: {
            accentColor: string;
            coverAssetId?: string | null;
            displayName: string;
            logoSquareAssetId?: string | null;
            logoWideAssetId?: string | null;
            primaryColor: string;
            qrSignDesign?: Record<string, never>;
            receiptFooter?: string;
            receiptHeader?: string;
            socialLinks?: Record<string, never>;
            welcomeMessage?: string;
        };
        BrandingVersion: {
            contrast: components["schemas"]["ContrastReport"];
            draft: components["schemas"]["BrandingDraft"];
            /** Format: uuid */
            id: string;
            images?: {
                cover: components["schemas"]["BrandImage"] | null;
                logoSquare: components["schemas"]["BrandImage"] | null;
                logoWide: components["schemas"]["BrandImage"] | null;
            };
            /** Format: uuid */
            organisationId?: string;
            publishedAt?: string | null;
            publishedByName?: string | null;
            /** @enum {string} */
            status: "draft" | "published" | "superseded";
            storeName?: string;
            tokens: components["schemas"]["BrandTokens"];
            /** Format: date-time */
            updatedAt?: string;
            updatedByName?: string | null;
            version: number;
        };
        BrandTokens: {
            accent: string;
            accentSubtle?: string;
            coverUrl?: string | null;
            displayName: string;
            logoSquareUrl?: string | null;
            logoWideUrl?: string | null;
            onAccent: string;
            onPrimary: string;
            primary: string;
            primaryHover?: string;
            primaryPressed?: string;
            primarySubtle?: string;
            primaryText: string;
            receiptFooter?: string;
            receiptHeader?: string;
            socialLinks?: Record<string, never>;
            welcomeMessage?: string;
        };
        CartLineInput: {
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            expectedUnitPriceKobo?: number;
            /** Format: uuid */
            productId: string;
            quantity: number;
        };
        CartQuote: {
            blocked: {
                /** Format: uuid */
                productId: string;
                /** @enum {string} */
                reason: "till_only" | "category_off" | "price_updating" | "not_ready";
            }[];
            itemCount: number;
            limitExceeded: ("value" | "items") | null;
            lines: {
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                lineTotalKobo: number;
                name: string;
                /** Format: uuid */
                productId: string;
                quantity: number;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                unitPriceKobo: number;
            }[];
            priceChanges: {
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                newPriceKobo: number;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                oldPriceKobo: number;
                /** Format: uuid */
                productId: string;
            }[];
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            totalKobo: number;
        };
        CartSnapshot: {
            /** Format: date-time */
            clientUpdatedAt: string;
            items: components["schemas"]["CartLineInput"][];
            lastScreen?: string;
        };
        Catalogue: {
            /** Format: uuid */
            branchId: string;
            categories: {
                active: boolean;
                /** Format: uuid */
                id: string;
                name: string;
            }[];
            /** Format: date-time */
            generatedAt: string;
            products: components["schemas"]["CatalogueProduct"][];
            version: number;
        };
        CatalogueProduct: {
            barcode: string;
            /** Format: uuid */
            categoryId: string;
            /** Format: uuid */
            id: string;
            name: string;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            priceKobo: number;
            /** @enum {string} */
            status: "available" | "till_only" | "category_off" | "price_updating" | "not_ready";
        };
        Category: {
            branches: {
                activatedAt?: string | null;
                active: boolean;
                /** Format: uuid */
                branchId: string;
                hasBaseline?: boolean;
            }[];
            /** @enum {string} */
            checkLevel: "standard" | "extra";
            /** @enum {string} */
            checkLevelFloor: "standard" | "extra";
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: "standard" | "custom";
            name: string;
            readiness?: {
                missingBarcode: number;
                missingWeight: number;
                outOfStock: number;
                ready: number;
                soldByWeight?: number;
                tillOnly: number;
                total?: number;
                variablePrice?: number;
            };
        };
        CategoryCreate: {
            barcodes?: string[];
            /** @enum {string} */
            checkLevel?: "standard" | "extra";
            name: string;
            posDepartments?: string[];
            productIds?: string[];
        };
        CategoryPatch: {
            addProductIds?: string[];
            /** @enum {string} */
            checkLevel?: "standard" | "extra";
            name?: string;
            removeProductIds?: string[];
        };
        CheckerSignal: {
            /** @description The figures behind the signal; which keys depends on the signal. */
            metrics: {
                branchMismatchRateBps?: number;
                flaggedChecks?: number;
                largeBaskets?: number;
                medianDurationMs?: number;
                mismatchRateBps?: number;
                notWeighed?: number;
            };
            name: string;
            /** @enum {string} */
            signal: "low_mismatch_rate" | "fast_flagged_checks" | "large_basket_not_weighed";
            /** Format: uuid */
            userId: string;
            /** Format: date-time */
            windowEnd: string;
        };
        CheckInRequest: {
            /** @enum {string} */
            entryPoint?: "store_qr" | "skipa_home_scan" | "resume";
            qrCode: string;
        };
        ClientEvent: {
            branchId?: string | null;
            /** Format: uuid */
            clientEventId: string;
            name: string;
            networkType?: string;
            /** Format: date-time */
            occurredAt: string;
            properties: Record<string, never>;
            screen?: string;
            sessionId?: string | null;
        };
        ContrastReport: {
            pairs: {
                name: string;
                passes: boolean;
                ratio: number;
                required: number;
                suggested?: string | null;
            }[];
            passes: boolean;
        };
        CreateOrder: {
            /** @enum {string} */
            channel: "card" | "bank_transfer" | "ussd";
            items: components["schemas"]["CartLineInput"][];
            /** Format: uuid */
            sessionId: string;
        };
        DataRequest: {
            completedAt?: string | null;
            /** Format: date-time */
            createdAt?: string;
            downloadUrl?: string | null;
            /** Format: date-time */
            dueAt: string;
            /** Format: uuid */
            id: string;
            shopperLabel?: string;
            /** @enum {string} */
            status: "received" | "in_progress" | "completed" | "rejected";
            /** @enum {string} */
            type: "export" | "delete";
        };
        Device: {
            /** Format: uuid */
            deviceId: string;
            /** @description Signed token; send as X-Skipa-Device. */
            deviceToken: string;
        };
        DeviceRegistration: {
            appVersion: string;
            browser?: string;
            /** @enum {string} */
            platform: "web" | "ios" | "android";
        };
        Dispute: {
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            amountKobo: number;
            /** Format: uuid */
            branchId?: string;
            branchName?: string;
            category?: string | null;
            /** Format: date-time */
            createdAt?: string;
            /** Format: date-time */
            dueAt: string;
            evidenceAttempts?: number;
            evidenceLastAttemptAt?: string | null;
            evidenceLastError?: string | null;
            evidenceSubmittedAt?: string | null;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            liability?: "store" | "skipa";
            /** Format: uuid */
            orderId: string;
            orderNumber?: string;
            /** Format: uuid */
            organisationId?: string;
            reference?: string;
            resolvedAt?: string | null;
            /** @enum {string} */
            status: "open" | "evidence_submitted" | "awaiting_bank" | "won" | "lost" | "accepted";
            storeName?: string;
        };
        EmailReceipt: {
            /** Format: email */
            email?: string;
        };
        EndSessions: {
            /** @description Kept in the audit log. */
            reason: string;
        };
        Error: {
            error: {
                /** @example PAY-007 */
                code: string;
                details?: {
                    attemptsLeft?: number;
                    field?: string;
                    reason?: string;
                };
                message: string;
                /** @description Short reference shown to users (ER-08). */
                requestId: string;
                /** @description Plain-English message safe to show (ER-07). */
                userMessage: string;
            };
        };
        ErrorEvent: {
            app: string;
            branchName: string | null;
            browser: string | null;
            code: string;
            device: string | null;
            environment: string;
            /** @description The event in GlitchTip, with the steps before it (breadcrumbs). */
            glitchtipUrl: string | null;
            /** Format: uuid */
            id: string;
            /** @description The request in the API logs (Grafana). */
            logsUrl: string | null;
            message: string;
            /** Format: date-time */
            occurredAt: string;
            /** @description The request's Paystack calls in the API logs (Grafana). */
            paystackLogsUrl: string | null;
            release: string;
            requestId: string | null;
            resolution: {
                note: string | null;
                release: string;
                /** Format: date-time */
                resolvedAt: string;
                resolvedByName: string | null;
            } | null;
            role: string | null;
            /** @description Screen or API route, scrubbed. */
            screen: string | null;
            /** @enum {string} */
            severity: "critical" | "high" | "medium" | "low";
            storeName: string | null;
        };
        ErrorResolve: {
            note?: string | null;
            /** @description The release with the fix. */
            release: string;
        };
        ErrorsSummary: {
            byBrowser: {
                browser: string;
                events: number;
            }[];
            /** @description ER-12: raise it above this. */
            errorRateAlertPct: number;
            /** @description Null without sessions. */
            errorRatePct: number | null;
            /** Format: date-time */
            from: string;
            /** @description Newest first, at most 10: compare a release with the one before. */
            releases: {
                errorRatePct: number | null;
                /** @description Indexed error events in this release. */
                events: number;
                /** Format: date-time */
                firstSeenAt: string;
                release: string;
                sessions: number;
                sessionsWithError: number;
            }[];
            /** @description Web app sessions (the SDK's session tracking). */
            sessions: number;
            sessionsWithError: number;
            /** @description Null until the uptime monitor is set up (lead, 8 Dec 2026). */
            uptime30dPct: number | null;
        };
        ErrorSummary: {
            browser?: string | null;
            code: string;
            count: number;
            glitchtipUrl?: string | null;
            /** Format: date-time */
            lastSeenAt: string;
            message: string;
            organisationId?: string | null;
            release?: string;
            resolution?: {
                release: string;
                /** @description Seen again after it was resolved, in another release. */
                reopened: boolean;
                /** Format: date-time */
                resolvedAt: string;
            } | null;
            /** @enum {string} */
            severity: "critical" | "high" | "medium" | "low";
            storeName?: string | null;
        };
        EventBatch: {
            events: components["schemas"]["ClientEvent"][];
        };
        ExitCheck: {
            actualWeightGrams?: number | null;
            /** Format: uuid */
            branchId: string;
            /** Format: uuid */
            checkerId?: string;
            checkerName: string;
            completedAt?: string | null;
            /** @enum {string} */
            decision?: "clear" | "flagged" | "invalid";
            durationMs?: number | null;
            expectedWeightGrams?: number | null;
            flagReasons?: string[];
            /** Format: uuid */
            id: string;
            mismatchResolution?: string | null;
            mismatchResolvedAt?: string | null;
            mismatchResolvedByName?: string | null;
            notes?: string | null;
            paidAt?: string | null;
            randomCheck?: boolean;
            receiptNumber?: string | null;
            result: ("clear" | "match" | "mismatch" | "invalid" | "abandoned") | null;
            /** Format: date-time */
            startedAt: string;
        };
        ExitComplete: {
            mismatchReasons?: ("item_missing" | "extra_item" | "wrong_item" | "weight_out_of_tolerance" | "other")[];
            notes?: string;
            /** @enum {string} */
            result: "match" | "mismatch";
            tickedOrderItemIds: string[];
        };
        ExitDecision: {
            branchName?: string | null;
            /** Format: uuid */
            checkId: string;
            /** @enum {string} */
            decision: "clear" | "flagged" | "invalid";
            expectedWeightGrams?: number | null;
            invalidReason?: ("not_paid" | "already_used" | "expired" | "other_branch" | "not_found" | "refunded") | null;
            items?: {
                flagged: boolean;
                flagReason?: string | null;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                lineTotalKobo?: number;
                name: string;
                /** Format: uuid */
                orderItemId: string;
                quantity: number;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                unitPriceKobo?: number;
            }[];
            largeBasket?: boolean;
            randomCheck?: boolean;
            receipt: {
                /** Format: date-time */
                exitValidUntil?: string;
                itemCount: number;
                /** Format: date-time */
                paidAt: string;
                receiptNumber: string;
            } | null;
            usedAt?: string | null;
            weightRangeGrams?: {
                max: number;
                min: number;
            } | null;
        };
        ExitLogFigures: {
            byResult: {
                abandoned: number;
                clear: number;
                invalid: number;
                match: number;
                mismatch: number;
                open: number;
            };
            checks: number;
            flagged: number;
            /** @description Median time to check a flagged basket. */
            medianFlaggedCheckSeconds: number | null;
            /** @description Median time from payment to the start of the exit check. */
            medianPaymentToCheckSeconds: number | null;
            /** @description Mismatches among flagged checks that ended in a match or mismatch, in basis points; null with none. */
            mismatchRateBps: number | null;
        };
        ExitLogSummary: {
            /** @description Every checker with a check in the period, by name. */
            checkers: {
                figures: components["schemas"]["ExitLogFigures"];
                /** Format: uuid */
                id: string;
                name: string;
            }[];
            /** @description With checkerId: that checker’s quickest finished flagged checks, at most 5. Otherwise empty. */
            fastestFlagged: components["schemas"]["ExitCheck"][];
            total: components["schemas"]["ExitLogFigures"];
        };
        ExitLookup: {
            qrPayload?: string;
            receiptNumber?: string;
        };
        ExitMismatchResolve: {
            /** @description What was done, e.g. "Paid for the extra item at till 2". */
            note: string;
        };
        Export: {
            completedAt?: string | null;
            /** Format: date-time */
            createdAt: string;
            dataset: string;
            downloadUrl?: string | null;
            expiresAt?: string | null;
            filters?: Record<string, never>;
            format: string;
            /** Format: uuid */
            id: string;
            requestedByName?: string | null;
            rowCount?: number | null;
            /** @enum {string} */
            status: "queued" | "running" | "ready" | "failed" | "expired";
        };
        ExportCreate: {
            /** @enum {string} */
            dataset: "receipts" | "exit_checks" | "refunds" | "disputes" | "support_tickets" | "shoppers" | "reconciliation" | "audit_log" | "transactions" | "stores";
            filters: Record<string, never>;
            /** @enum {string} */
            format: "csv" | "xlsx";
        };
        Faq: {
            active?: boolean;
            answer: string;
            askedCount?: number;
            branchAnswers?: {
                answer: string;
                /** Format: uuid */
                branchId: string;
            }[];
            helpedPct?: number | null;
            /** Format: uuid */
            id: string;
            keywords?: string[];
            notHelpedCount?: number;
            offerSupport?: boolean;
            orderStates?: string[];
            question: string;
            screens?: string[];
            topic?: ("payment" | "refund" | "wrong_price" | "exit" | "app" | "account" | "other") | null;
        };
        FaqInput: {
            active?: boolean;
            answer: string;
            branchAnswers?: {
                answer: string;
                /** Format: uuid */
                branchId: string;
            }[];
            keywords?: string[];
            offerSupport?: boolean;
            orderStates?: string[];
            question: string;
            screens?: string[];
            topic?: ("payment" | "refund" | "wrong_price" | "exit" | "app" | "account" | "other") | null;
        };
        FaqMatch: {
            answer?: string | null;
            confidence: number;
            faqId?: string | null;
            matched: boolean;
            offerSupport: boolean;
            paymentState?: ("created" | "pending" | "paid" | "failed" | "exited" | "refund_requested" | "awaiting_head_office" | "refunded" | "partially_refunded" | "disputed" | "chargeback_won" | "chargeback_lost") | null;
            questionId?: string | null;
        };
        FaqMatchRequest: {
            branchId?: string | null;
            orderId?: string | null;
            query: string;
            screen: string;
        };
        FaqTestMatch: {
            query: string;
        };
        FeatureFlag: {
            description: string;
            enabled: boolean;
            key: string;
            rollout: {
                branchIds?: string[];
                organisationIds?: string[];
                percent?: number;
            };
            /** Format: date-time */
            updatedAt?: string;
            updatedByName?: string | null;
        };
        FeatureFlagPatch: {
            enabled?: boolean;
            reason: string;
            rollout?: Record<string, never>;
        };
        Health: {
            checks?: Record<string, never>;
            release?: string;
            /** @enum {string} */
            status: "ok" | "degraded" | "down";
        };
        Heartbeat: {
            appVersion?: string;
            networkType?: string;
            /** Format: date-time */
            sentAt: string;
        };
        HelpFeedback: {
            helped: boolean;
        };
        InviteInfo: {
            email: string;
            organisationName: string | null;
            /** @enum {string} */
            role: "exit_checker" | "store_manager" | "head_office_admin" | "super_admin" | "support_agent";
            /** @enum {string} */
            status: "pending" | "accepted" | "cancelled" | "expired";
        };
        LiveActivity: {
            /** @description Newest first, at most 50. */
            data: {
                /** @description paid and exit_check: the order total; refund_requested: the refund. */
                amountKobo: number | null;
                /** Format: date-time */
                at: string;
                /** Format: uuid */
                branchId: string;
                branchName: string;
                /** @description check_in: entry point (store_qr, skipa_home_scan, resume); paid: channel (card, bank_transfer, ussd); exit_check: result (clear, match, mismatch, invalid, abandoned); refund_requested: reason; ticket: category. */
                detail: string | null;
                /**
                 * Format: uuid
                 * @description The session, order, exit check, refund or ticket.
                 */
                id: string;
                /** @enum {string} */
                kind: "check_in" | "paid" | "exit_check" | "refund_requested" | "ticket";
                /** @description The order number, or the ticket number for a ticket. */
                reference: string | null;
                shopperLabel: string;
            }[];
            /** Format: date-time */
            from: string;
        };
        LiveShoppers: {
            /** @description Longest in store first, at most 100. */
            data: {
                /** Format: uuid */
                branchId: string;
                branchName: string;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                cartValueKobo: number;
                itemCount: number;
                /** Format: date-time */
                lastActivityAt: string;
                /** Format: uuid */
                sessionId: string;
                /** @description First name and initial if the shopper shares their profile with the store, else the masked number, or Guest. */
                shopperLabel: string;
                /** Format: date-time */
                startedAt: string;
                /** @enum {string} */
                state: "shopping" | "paying";
            }[];
            /** @description Open sessions active in the last 30 minutes. */
            total: number;
        };
        LiveSnapshot: {
            branches?: {
                code: string;
                /** Format: uuid */
                id: string;
                lastSwitch?: {
                    byName: string | null;
                    /** Format: date-time */
                    offAt: string;
                    /** @description Null while still off. */
                    onAt: string | null;
                    reason: string | null;
                } | null;
                mismatches: number;
                name: string;
                openAlerts: number;
                /** @enum {string} */
                posSync: "ok" | "failing" | "not_connected";
                randomChecks7d?: {
                    /** @description Paid baskets in 7 days. */
                    baskets: number;
                    /** @description Random full checks done in 7 days. */
                    checked: number;
                };
                receipts: number;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                salesKobo: number;
                shoppersInStore: number;
                /** @enum {string} */
                skipaStatus: "on" | "off";
                switchedOffAt: string | null;
                switchedOffByName: string | null;
                switchedOffReason: string | null;
            }[];
            errorRateAlertPct?: number;
            errorRatePct?: number | null;
            exitDevices: {
                /** Format: uuid */
                id: string;
                label: string;
                lastHeartbeatAt?: string | null;
                /** @enum {string} */
                status: "online" | "offline";
            }[];
            needsAction: components["schemas"]["Alert"][];
            organisations?: components["schemas"]["OverviewOrganisation"][];
            paymentsConfirming: number;
            platform?: components["schemas"]["PlatformSwitchState"];
            sameDayLastWeek?: {
                receipts: number;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                salesKobo: number;
                shoppers: number;
            };
            shoppersInStore: number;
            today: {
                exitChecks: number;
                mismatches: number;
                receipts: number;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                salesKobo: number;
                shoppers: number;
            };
        };
        LossCount: {
            /** Format: uuid */
            branchId: string;
            /** Format: uuid */
            categoryId: string;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            lossKobo: number;
            /** Format: date */
            weekStart: string;
        };
        LoyaltyRules: {
            bonuses?: Record<string, never>[];
            dailyCapPerStore: number;
            /** Format: date-time */
            effectiveFrom?: string;
            perVisit: number;
            tiersEnabled: boolean;
            version: number;
        };
        MessageCreate: {
            body: string;
            /** Format: uuid */
            clientMessageId: string;
            internalNote?: boolean;
        };
        NotificationPreference: {
            alertKey: string;
            critical: boolean;
            email: boolean;
            inApp: boolean;
        };
        OnboardingChecklist: {
            contacts?: {
                headOffice: {
                    email: string;
                    name: string;
                } | null;
                it: {
                    email: string | null;
                    name: string;
                    phone: string | null;
                } | null;
                skipaLead: {
                    /** Format: uuid */
                    id: string;
                    name: string;
                } | null;
            };
            /** Format: uuid */
            organisationId: string;
            stagingTest?: {
                errorCode: string | null;
                firstSalePostedAt: string | null;
                lastSyncAt: string | null;
                productsSeen: number | null;
                /**
                 * @description From the last POS catalogue sync and the first sale posted: catalogue_only means the catalogue synced but no sale has reached the POS yet (file mode passes on the sync alone).
                 * @enum {string}
                 */
                status: "not_run" | "running" | "failed" | "catalogue_only" | "passed";
            };
            steps: {
                completedAt?: string | null;
                detail?: string | null;
                /** @enum {string} */
                key: "agreement_signed" | "paystack_subaccount" | "pos_connected" | "catalogue_imported" | "weights_complete" | "baselines_collected" | "staff_invited" | "qr_printed" | "go_live_approved";
                label: string;
                note?: string | null;
                /** @enum {string} */
                status: "done" | "now" | "todo" | "not_applicable";
            }[];
            targetGoLiveOn?: string | null;
        };
        OnboardingStepUpdate: {
            note?: string;
            /** @enum {string} */
            status: "done" | "todo" | "not_applicable";
        };
        Order: {
            /** Format: uuid */
            branchId: string;
            /** Format: date-time */
            createdAt: string;
            exitValidUntil?: string | null;
            /** Format: uuid */
            id: string;
            itemCount: number;
            items: components["schemas"]["OrderItem"][];
            orderNumber: string;
            paidAt?: string | null;
            pendingSince?: string | null;
            /** @description True after 2 minutes pending (SH-19, PAY-007). */
            pendingTooLong?: boolean;
            receiptId?: string | null;
            /** @enum {string} */
            status: "created" | "pending" | "paid" | "failed" | "exited" | "refund_requested" | "awaiting_head_office" | "refunded" | "partially_refunded" | "disputed" | "chargeback_won" | "chargeback_lost";
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            totalKobo: number;
        };
        OrderItem: {
            barcode?: string;
            categoryName: string;
            /** Format: uuid */
            id: string;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            lineTotalKobo: number;
            name: string;
            quantity: number;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            unitPriceKobo: number;
        };
        Organisation: {
            adoptionPct?: number | null;
            branches?: number;
            branchesLive?: number;
            branchesOnboarding?: number;
            city?: string | null;
            /** Format: uuid */
            id: string;
            legalName?: string;
            name: string;
            paystackSubaccountCode?: string | null;
            pilotEndsOn?: string | null;
            /** @enum {string} */
            plan: "pilot" | "paid";
            platformFeeBps: number;
            posConnector?: string | null;
            posMode?: ("api" | "file") | null;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            sales30dKobo?: number;
            /** @enum {string} */
            status: "onboarding" | "pilot" | "live" | "paused" | "ended";
            syncFailures24h?: number;
            syncHealth?: string;
        };
        OrganisationCreate: {
            /** Format: email */
            headOfficeEmail: string;
            headOfficeName?: string;
            legalName: string;
            name: string;
            /** Format: date */
            pilotEndsOn?: string;
            /** @enum {string} */
            plan: "pilot" | "paid";
            platformFeeBps?: number;
        };
        OrganisationPatch: {
            itContact?: {
                /** Format: email */
                email?: string;
                name: string;
                phone?: string;
            } | null;
            name?: string;
            platformFeeBps?: number;
            reason: string;
            skipaLeadUserId?: string | null;
            /** @enum {string} */
            status?: "onboarding" | "pilot" | "live" | "paused" | "ended";
            targetGoLiveOn?: string | null;
        };
        OtpChallenge: {
            /** Format: uuid */
            challengeId: string;
            destinationMasked: string;
            /** Format: date-time */
            expiresAt: string;
            /** Format: date-time */
            resendAfter: string;
        };
        OtpRequest: {
            /** @description E.164 phone (+234…) for shoppers, email for staff. */
            destination: string;
            inviteToken?: string;
            /** @enum {string} */
            purpose: "shopper_register" | "shopper_sign_in" | "staff_sign_in" | "admin_sign_in";
            /** @enum {string} */
            surface?: "exit" | "store" | "admin";
        };
        OtpVerify: {
            /** Format: uuid */
            challengeId: string;
            code: string;
            exitDeviceLabel?: string;
        };
        /** @description A store on the admin overview (gap 75); ended stores are left out. */
        OverviewOrganisation: {
            /** @description Live branches with Skipa switched on. */
            branchesLive: number;
            /** @description Shopper app errors per 100 check-ins today; null with no check-ins. */
            errorRatePct: number | null;
            /** Format: uuid */
            id: string;
            name: string;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            salesTodayKobo: number;
            shoppersInStore: number;
            /** @enum {string} */
            status: "onboarding" | "pilot" | "live" | "paused";
        };
        PageAdminAccessEntry: {
            data: components["schemas"]["AdminAccessEntry"][];
            nextCursor: string | null;
        };
        PageAlert: {
            data: components["schemas"]["Alert"][];
            nextCursor: string | null;
        };
        PageAuditEntry: {
            data: components["schemas"]["AuditEntry"][];
            nextCursor: string | null;
        };
        PageDispute: {
            data: components["schemas"]["Dispute"][];
            nextCursor: string | null;
        };
        PageExitCheck: {
            data: components["schemas"]["ExitCheck"][];
            nextCursor: string | null;
        };
        PageExport: {
            data: components["schemas"]["Export"][];
            nextCursor: string | null;
        };
        PageOrganisation: {
            data: components["schemas"]["Organisation"][];
            nextCursor: string | null;
        };
        PageProduct: {
            data: components["schemas"]["Product"][];
            nextCursor: string | null;
        };
        PageReceiptListItem: {
            data: components["schemas"]["ReceiptListItem"][];
            nextCursor: string | null;
            totals?: {
                count: number;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                totalKobo: number;
            };
        };
        PageReconItem: {
            data: components["schemas"]["ReconItem"][];
            nextCursor: string | null;
        };
        PageRefund: {
            data: components["schemas"]["Refund"][];
            nextCursor: string | null;
        };
        PageShopperAdmin: {
            data: components["schemas"]["ShopperAdmin"][];
            nextCursor: string | null;
        };
        PageShopperForStore: {
            data: components["schemas"]["ShopperForStore"][];
            nextCursor: string | null;
            summary?: {
                /** @description One decimal place. */
                avgVisits90d: number | null;
                byStars: {
                    /** @description Pass it as starRange to filter. */
                    range: string;
                    shoppers: number;
                }[];
                /** @description First paid visit in the last 7 days. */
                newThisWeek: number;
                /** @description Of shoppers seen in 30 days, the share who came back. */
                repeat30dPct: number | null;
                shoppers: number;
                starsIssuedThisMonth: number;
            };
        };
        PageTicket: {
            data: components["schemas"]["Ticket"][];
            nextCursor: string | null;
        };
        PageUserAdmin: {
            data: components["schemas"]["UserAdmin"][];
            nextCursor: string | null;
        };
        PaymentAttempt: {
            /** @description Pass to PaystackPop.resumeTransaction(). */
            accessCode: string;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            amountKobo: number;
            /** Format: uuid */
            attemptId: string;
            /** @description Redirect fallback (Q09). */
            authorizationUrl: string;
            publicKey: string;
            reference: string;
        };
        PaymentChannelStats: {
            channels: {
                /** @description Payments started that finished, paid or not. */
                attempts: number;
                /** @enum {string} */
                channel: "card" | "bank_transfer" | "ussd";
                /** @description Share of all paid baskets. */
                sharePct: number;
                /** @description Paid of those; null with none. */
                successPct: number | null;
            }[];
            /** Format: date-time */
            from: string;
        };
        PayoutReport: {
            bankLast4?: string | null;
            bankName?: string | null;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            chargebacksKobo: number;
            /** Format: date */
            date: string;
            paidOutOn?: string | null;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            payoutKobo: number;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            paystackFeesKobo: number;
            receipts: number;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            refundsPaidByStoreKobo: number;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            salesKobo: number;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            skipaFeeKobo: number;
            /** @enum {string} */
            status: "tied" | "mismatch" | "awaiting_payout";
        };
        PersonalDataAccessGrant: {
            /** Format: date-time */
            expiresAt: string;
            /** @description Send as X-Skipa-Access-Grant. */
            grantToken: string;
        };
        PersonalDataAccessRequest: {
            organisationId?: string | null;
            reason: string;
            subjectId?: string | null;
            /** @enum {string} */
            subjectType: "shopper" | "organisation_shoppers" | "order";
        };
        PlanChange: {
            /** Format: date */
            pilotEndsOn?: string;
            /** @enum {string} */
            plan: "pilot" | "paid";
            platformFeeBps?: number;
            reason: string;
        };
        PlatformSettings: {
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            chargebackReserveLowWaterKobo?: number;
            defaults?: {
                largeBasketItems?: number;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                priceThresholdKobo?: number;
                randomCheckRatePct?: number;
                stalePriceHours?: number;
                weightToleranceBps?: number;
            };
            emailDailyReserve?: number;
            timeouts?: Record<string, never>;
        };
        PlatformSwitch: {
            /** @description Must equal 'SWITCH OFF SKIPA' to switch off (SA-05). */
            confirmation: string;
            enabled: boolean;
            reason: string;
        };
        /** @description Skipa for every store (SA-05, gap 76). Changes are also sent as platform.switched on the platform channel. */
        PlatformSwitchState: {
            /** @description The super admin who switched it. */
            by: string | null;
            on: boolean;
            reason: string | null;
            /** @description Null if never switched. */
            since: string | null;
        };
        PosConnectionInput: {
            config?: Record<string, never>;
            connectorKey: string;
            /** @enum {string} */
            mode: "api" | "file";
            skipaTillId?: string;
            /** @enum {string} */
            status?: "testing" | "live" | "disabled";
        };
        PosFile: {
            businessDate?: string | null;
            /** Format: date-time */
            createdAt: string;
            /** @enum {string} */
            direction: "inbound" | "outbound";
            downloadUrl?: string | null;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: "products" | "sales_refunds" | "shift_close" | "weights";
            result?: {
                applied: number;
                /** @description The first 20 bad rows, by line. */
                errors: string[];
                rejected: number;
            } | null;
            rowCount?: number;
            status: string;
        };
        PosHealth: {
            connector?: string;
            failures24h: number;
            lastSuccessAt?: string | null;
            lastSyncAt: string | null;
            /** @enum {string} */
            mode: "api" | "file";
            pendingPostings?: number;
            /** @enum {string} */
            status: "testing" | "live" | "failing" | "disabled";
        };
        Product: {
            barcode: string | null;
            branchPrices?: {
                /** Format: uuid */
                branchId: string;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                priceKobo: number;
                /** Format: date-time */
                priceSyncedAt: string;
                stockQty?: number | null;
            }[];
            categoryId: string | null;
            extraChecks: boolean;
            /** Format: uuid */
            id: string;
            name: string;
            posDepartment?: string | null;
            /** @enum {string} */
            readiness: "ready" | "missing_weight" | "missing_barcode" | "variable_price" | "sold_by_weight" | "category_off" | "till_only" | "price_stale";
            soldThroughSkipa: boolean;
            weightGrams?: number | null;
        };
        ProductPatch: {
            /** Format: uuid */
            categoryId?: string;
            extraChecks?: boolean;
            reason: string;
            soldThroughSkipa?: boolean;
            weightGrams?: number;
        };
        QrCode: {
            active: boolean;
            code: string;
            /** Format: uuid */
            id: string;
            lastPrintedAt?: string | null;
            locationLabel: string;
            scans7d: number;
            signsPrinted?: number;
        };
        QrCodeCreate: {
            locationLabel: string;
        };
        QrSign: {
            branchName: string;
            code: string;
            /** @description "Powered by Skipa" (BR-08). */
            footer: string;
            heading: string;
            locationLabel: string;
            /** @description Text colour on `primary`. */
            onPrimary: string;
            /** @description Brand colour behind the store name (#RRGGBB). */
            primary: string;
            /** @description The brand name, or the store name with Skipa branding. */
            storeName: string;
            subheading: string;
            /** @description What the QR encodes: draw a standard black-on-white code. */
            url: string;
        };
        Rating: {
            comment?: string;
            score: number;
        };
        RealtimeEvent: {
            /** Format: date-time */
            at: string;
            data: Record<string, never>;
            id: string;
            /** @enum {string} */
            type: "order.updated" | "receipt.issued" | "exit.check_recorded" | "exit.device_status" | "refund.updated" | "ticket.message" | "ticket.updated" | "alert.raised" | "live.counters" | "branch.status" | "catalogue.updated" | "platform.switched";
        };
        Receipt: {
            branchName: string;
            cardLast4?: string | null;
            exit: {
                qrPayload?: string | null;
                /** @enum {string} */
                status: "valid" | "used" | "expired" | "refunded";
                usedAt?: string | null;
                /** Format: date-time */
                validUntil: string;
            };
            /** Format: uuid */
            id: string;
            /** Format: date-time */
            issuedAt: string;
            itemCount?: number;
            items: components["schemas"]["OrderItem"][];
            /** Format: uuid */
            orderId: string;
            paymentMethod: string;
            rating?: number | null;
            ratingPrompt?: boolean;
            receiptNumber: string;
            refund?: components["schemas"]["Refund"] | null;
            store: components["schemas"]["BrandTokens"];
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            totalKobo: number;
        };
        ReceiptListItem: {
            branchName: string;
            channel?: string;
            exitResult?: ("clear" | "match" | "mismatch" | "invalid" | "abandoned" | "waiting") | null;
            flagged?: boolean;
            /** Format: uuid */
            id: string;
            /** Format: date-time */
            issuedAt: string;
            itemCount?: number;
            /** Format: uuid */
            orderId?: string;
            /** @enum {string} */
            paymentState?: "confirmed" | "charged_twice";
            phoneMasked?: string | null;
            posAttempts?: number;
            /** @enum {string} */
            posPostingStatus?: "none" | "pending" | "posted" | "failed" | "dead" | "exported" | "confirmed";
            receiptNumber: string;
            shopperLabel?: string;
            /** @enum {string} */
            status: "created" | "pending" | "paid" | "failed" | "exited" | "refund_requested" | "awaiting_head_office" | "refunded" | "partially_refunded" | "disputed" | "chargeback_won" | "chargeback_lost";
            storeName: string;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            totalKobo: number;
        };
        ReceiptTrace: {
            cart?: {
                items: number;
                /** @description From check-in to the order being created. */
                minutes: number;
            } | null;
            checkIn?: {
                appVersion: string;
                /** Format: date-time */
                at: string;
                branchName: string;
                /** @description Platform and browser, e.g. "web · chrome". */
                device: string;
                /** @enum {string} */
                entryPoint: "store_qr" | "skipa_home_scan" | "resume";
            } | null;
            disputes?: components["schemas"]["Dispute"][];
            exitChecks: components["schemas"]["ExitCheck"][];
            order: components["schemas"]["Order"];
            payment: {
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                amountKobo: number;
                cardBin?: string | null;
                cardLast4?: string | null;
                channel: string;
                paystackFeesKobo?: number | null;
                reference: string;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                skipaFeeKobo?: number;
            };
            payout?: {
                batchKobo?: number | null;
                /** Format: date */
                date: string;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                payoutKobo: number;
                settledOn?: string | null;
            } | null;
            posPosting: {
                posReference?: string | null;
                postedAt?: string | null;
                status: string;
            };
            receipt: components["schemas"]["Receipt"];
            refund?: components["schemas"]["Refund"] | null;
            requestId?: string | null;
            timeline: {
                actor: string;
                /** Format: date-time */
                at: string;
                label: string;
                requestId?: string | null;
            }[];
        };
        Receivable: {
            balanceKobo: number;
            items?: {
                /** @description Signed: + a lost chargeback, − a payment. */
                amountKobo: number;
                /** Format: date-time */
                createdAt: string;
                disputeId: string | null;
                /** Format: uuid */
                id: string;
                /** @enum {string} */
                kind: "chargeback" | "payment";
                orderNumber: string | null;
                reason: string;
                recordedByName: string | null;
            }[];
            openItems?: number;
            /** Format: uuid */
            organisationId: string;
            storeName?: string;
        };
        ReceivablePaymentRequest: {
            /**
             * Format: int64
             * @description What the store paid; no more than it owes.
             */
            amountKobo: number;
            /** @description How and when it paid, e.g. the bank transfer reference. */
            reason: string;
        };
        ReconDay: {
            /** Format: date */
            date: string;
            /** Format: uuid */
            organisationId?: string;
            payoutKobo: number | null;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            posSalesKobo: number;
            receipts: number;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            salesKobo: number;
            /** @enum {string} */
            status: "matched" | "mismatch" | "awaiting_payout" | "resolved";
            storeName?: string;
            unmatched: number;
        };
        ReconItem: {
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            amountKobo?: number;
            branchId?: string | null;
            branchName?: string | null;
            /** Format: date */
            businessDate?: string;
            cause: string;
            detail: string;
            /** Format: uuid */
            id: string;
            liability?: ("store" | "skipa") | null;
            /** Format: uuid */
            organisationId?: string;
            paystackOk: boolean;
            posOk: boolean;
            receiptOk: boolean;
            reference?: string;
            /** @enum {string} */
            status: "open" | "resolved";
            storeName?: string;
            /** Format: uuid */
            subjectId: string;
            subjectType: string;
        };
        ReconResolve: {
            reason: string;
        };
        ReconRunQueued: {
            /** Format: date */
            date: string;
            /** @description Stores whose match was queued. */
            queued: number;
        };
        ReconRunRequest: {
            /**
             * Format: date
             * @description A day that has ended (WAT).
             */
            date: string;
            organisationId?: string | null;
        };
        ReconSummary: {
            /** Format: date-time */
            from: string;
            /** @description Of those, never an unmatched item. */
            matchedFirstTime: number;
            /** @description The share, in basis points (9970 = 99.7%); null with no baskets. */
            matchedFirstTimeBps: number | null;
            /** @description YYYY-MM (WAT). */
            month: string;
            openItems: number;
            /** @description Paid baskets in the last 30 days. */
            orders: number;
            /** @description Skipa's fee on this month's payout reports; head office only. */
            skipaFeesThisMonthKobo: number | null;
        };
        Refund: {
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            amountKobo: number;
            approvedAt?: string | null;
            /** Format: uuid */
            branchId?: string;
            branchName?: string;
            /** Format: date-time */
            createdAt: string;
            declineReason?: string | null;
            findings?: {
                exitResult: ("clear" | "match" | "mismatch" | "invalid" | "abandoned") | null;
                /** @description Paystack charges that succeeded for the order (2 or more: charged twice). */
                successfulCharges: number;
            };
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            liability?: "store" | "skipa";
            needsHeadOffice?: boolean;
            note?: string | null;
            /** Format: uuid */
            orderId: string;
            /** Format: uuid */
            organisationId?: string;
            paidAt?: string | null;
            paymentMethod?: ("cash" | "bank_transfer" | "card_reversal" | "other") | null;
            reason: string;
            receiptNumber?: string;
            recordedByName?: string | null;
            shopperLabel?: string;
            /** @enum {string} */
            status: "requested" | "awaiting_head_office" | "approved" | "declined" | "paid";
            storeName?: string;
            ticketId?: string | null;
        };
        RefundDecision: {
            note?: string;
        };
        RefundDecline: {
            reason: string;
        };
        RefundPaymentRecord: {
            /** @enum {string} */
            method: "cash" | "bank_transfer" | "card_reversal" | "other";
            note?: string;
            /** Format: date-time */
            paidAt: string;
            /** @description Required for bank_transfer. */
            reference?: string;
        };
        RefundRequest: {
            /** Format: uuid */
            clientRequestId: string;
            /** Format: email */
            contactEmail?: string;
            note?: string;
            /** @enum {string} */
            reason: "charged_twice" | "wrong_price" | "item_missing" | "changed_mind" | "did_not_leave" | "other";
        };
        Report: {
            branchId?: string | null;
            /** @description Metric dictionary entries (AN-08). */
            definitions?: Record<string, never>;
            /** Format: date */
            from: string;
            insights?: components["schemas"]["ReportInsight"][];
            report: string;
            series: {
                key: string;
                points: {
                    x: string;
                    y: number;
                }[];
            }[];
            /** Format: date */
            to: string;
            /** @description Sums of each series, rates and per-report figures (snake_case numbers, camelCase lists). Store reports: traffic byQrLocation[{location|null, sessions}]; funnel new_visitors, returning_visitors, abandonReasons[{reason, sessions}], abandonedAt[{screen, sessions}]; sales byCategory[{categoryId, category, salesKobo, items}]; products top, not_found_scans, not_included_scans, notFound[{barcode, scans, typed}], notIncluded[{barcode, reason, productName, scans}]; exit_loss byChecker[{checkerId, name, checks, flagged, mismatches, mismatchRate}], byReason[{reason, mismatches}]; payments byChannel, failureReasons[{reason, attempts}], refunds, refunds_kobo, chargebacks, chargebacks_kobo, chargebacks_lost; shoppers ratings, average_rating, byRating[{score, ratings}], comments[{receiptNumber, branchName, score, comment, ratedAt, shopperLabel}] (latest 20); support byCategory[{category, tickets}], byBranch[{branchId, branchName, tickets, medianFirstReplyMin}]. Platform reports: growth active_shoppers, cross_store_shoppers, registered_shoppers, week2_retention, cohorts[{week, shoppers, retained[weeks 1..n later]}]; conversion byNetwork[{network, sessions, paid, conversionRate}], byBrowser[{browser, …}]; revenue skipa_cost_kobo, pilot_sales_kobo, byChannel[{channel, receipts, salesKobo}]; product_health page_load_p75_ms, scan_p75_ms, payment_confirm_p75_ms, errors_per_100_sessions, pos_sync_success_rate; store_comparison stores[{organisationId, name, salesKobo, sessions, adoptionPct (null), conversionRate, averageRating, mismatchRate}]; loss lossWeekStart, categories[{storeName, branch, category, lossKobo, lossRateBps, allowedBps, status, …}], checkerAlerts[{checkerId, checkerName, organisationId, storeName, branchName, signal, raisedAt}], byStore[{organisationId, name, checks, flagged, randomRate, mismatchRate, medianSecondsToExit}]. */
            totals: Record<string, never>;
        };
        /** @description A "What stands out" note (gap 60): a headline figure that moved 10% or more against the previous period of the same length. Fixed rules, largest change first, at most 3. */
        ReportInsight: {
            /** @description Relative change on the previous period: 0.18 is +18%. */
            change: number;
            metric: string;
            text: string;
            /** @enum {string} */
            tone: "good" | "bad";
        };
        ReserveEntryCreate: {
            amountKobo: number;
            /** @enum {string} */
            entryType: "top_up" | "recovery_credit" | "adjustment";
            note: string;
        };
        ReserveSummary: {
            balanceKobo: number;
            entries: {
                amountKobo: number;
                /** Format: date-time */
                createdAt: string;
                entryType: string;
                /** Format: uuid */
                id: string;
                note: string;
            }[];
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            lowWaterMarkKobo: number;
        };
        ServiceHealth: {
            detail?: string;
            service: string;
            /** @enum {string} */
            status: "ok" | "warn" | "bad";
        };
        Session: {
            /** Format: date-time */
            expiresAt: string;
            secondStepRequired?: boolean;
            /** @enum {string} */
            surface: "shopper" | "exit" | "store" | "admin";
            /** @description Opaque token. Web apps also receive it as an httpOnly cookie. */
            token: string;
        };
        SessionInfo: {
            /** Format: date-time */
            createdAt: string;
            current: boolean;
            /** Format: uuid */
            id: string;
            /** Format: date-time */
            lastSeenAt: string;
            surface: string;
            userAgent?: string | null;
        };
        SettingsPatch: {
            reason: string;
            settings: components["schemas"]["BranchSettings"];
        };
        ShiftClose: {
            /** Format: uuid */
            branchId: string;
            byChannel: {
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                amountKobo: number;
                channel: string;
                count: number;
            }[];
            /** Format: date */
            date: string;
            itemsSold: number;
            refunds: {
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                amountKobo: number;
                count: number;
            };
            sales: {
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                amountKobo: number;
                count: number;
            };
        };
        ShiftSummary: {
            checks: number;
            clear?: number;
            flagged: number;
            invalid: number;
            medianPaymentToExitSeconds: number | null;
            mismatches: number;
            /** Format: date-time */
            startedAt: string;
        };
        ShopperAdmin: {
            /** Format: date-time */
            createdAt?: string;
            devices?: number;
            email?: string | null;
            /** Format: uuid */
            id: string;
            lastVisitAt?: string | null;
            name?: string | null;
            openRefunds?: number;
            phone?: string | null;
            phoneMasked: string;
            privacyNoticeVersion?: string | null;
            receipts: number;
            stars: number;
            /** @enum {string} */
            status: "active" | "suspended" | "deleted";
            stores?: {
                /** Format: date-time */
                lastPaidAt: string;
                name: string;
                /** Format: uuid */
                organisationId: string;
                sharesProfile: boolean;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                spentKobo: number;
                stars: number;
                visits: number;
            }[] | null;
            storesVisited?: number;
            /**
             * Format: int64
             * @description Amount in kobo (₦1 = 100 kobo).
             */
            totalSpentKobo?: number;
        };
        ShopperForStore: {
            /** Format: date-time */
            lastVisitAt: string;
            name: string;
            phoneMasked?: string;
            shopperRef: string;
            stars: number;
            visits: number;
        };
        ShopperPatch: {
            /** @enum {string} */
            avatar?: "tomi" | "mimi" | "ata" | "lubo" | "sardi";
            email?: string | null;
            emailReceipts?: boolean;
            marketingConsent?: boolean;
            name?: string;
        };
        ShopperProfile: {
            /** @enum {string} */
            avatar: "tomi" | "mimi" | "ata" | "lubo" | "sardi";
            email?: string | null;
            emailReceipts: boolean;
            /** Format: uuid */
            id: string;
            marketingConsent?: boolean;
            name: string;
            phoneMasked: string;
            starsTotal: number;
        };
        ShopperRegistration: {
            claimGuestStars?: boolean;
            /** Format: email */
            email?: string;
            emailReceipts?: boolean;
            marketingConsent: boolean;
            name: string;
            privacyNoticeVersion: string;
            registrationToken: string;
        };
        ShoppingSession: {
            branch: components["schemas"]["BranchPublic"];
            catalogueVersion: number;
            exitWindowMinutes: number;
            limits: {
                maxItems: number;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                maxValueKobo: number;
            };
            paymentChannels: ("card" | "bank_transfer" | "ussd")[];
            /** Format: uuid */
            sessionId: string;
            sessionTimeoutMinutes?: number;
            /** @enum {string} */
            status: "active" | "switched_off" | "payments_unavailable";
        };
        SkipaTeamInvite: {
            /** Format: email */
            email: string;
            name: string;
            /** @enum {string} */
            role: "super_admin" | "support_agent";
        };
        StaffInvite: {
            branchIds: string[];
            /** Format: email */
            email: string;
            name: string;
            /** @enum {string} */
            role: "exit_checker" | "store_manager" | "head_office_admin";
        };
        StaffMe: {
            branches?: {
                code: string;
                /** Format: uuid */
                id: string;
                name: string;
            }[];
            branchIds: string[];
            email: string;
            /** Format: uuid */
            id: string;
            name: string;
            organisationId: string | null;
            organisationName?: string | null;
            permissions: string[];
            /** @enum {string} */
            plan?: "pilot" | "paid";
            /** @enum {string} */
            role: "exit_checker" | "store_manager" | "head_office_admin" | "super_admin" | "support_agent";
            /** @enum {string} */
            secondStep?: "not_required" | "pending" | "passed";
            secondStepEnrolled?: boolean;
        };
        StaffMember: {
            activeSessions?: number;
            branchIds: string[];
            email: string;
            /** Format: uuid */
            id: string;
            invitedAt?: string | null;
            lastSignInAt?: string | null;
            name: string;
            /** @enum {string} */
            role: "exit_checker" | "store_manager" | "head_office_admin" | "super_admin" | "support_agent";
            /** @enum {string} */
            status: "pending" | "active" | "suspended" | "removed";
        };
        StaffPatch: {
            branchIds?: string[];
            reason: string;
            /** @enum {string} */
            role?: "exit_checker" | "store_manager" | "head_office_admin";
            /** @enum {string} */
            status?: "active" | "suspended";
        };
        StaffRemoval: {
            reason?: string;
        };
        StandardCategory: {
            active: boolean;
            /** @enum {string} */
            defaultCheckLevel: "standard" | "extra";
            description?: string;
            /** Format: uuid */
            id: string;
            key: string;
            name: string;
        };
        StandardCategoryPatch: {
            active?: boolean;
            /** @enum {string} */
            defaultCheckLevel?: "standard" | "extra";
            description?: string;
            name?: string;
        };
        Stars: {
            byStore: {
                /** Format: uuid */
                organisationId: string;
                stars: number;
                storeName: string;
            }[];
            recent: {
                /** Format: date-time */
                createdAt: string;
                delta: number;
                reason: string;
                storeName: string;
            }[];
            total: number;
        };
        StartPayment: {
            /** @enum {string} */
            channel: "card" | "bank_transfer" | "ussd";
        };
        StoreRefundCreate: {
            note?: string;
            /** Format: uuid */
            orderId: string;
            /** @enum {string} */
            reason: "charged_twice" | "wrong_price" | "item_missing" | "changed_mind" | "did_not_leave" | "other";
        };
        StoreSearchResult: {
            area: string;
            /** Format: uuid */
            branchId: string;
            branchName: string;
            latitude?: number | null;
            logoUrl?: string | null;
            longitude?: number | null;
            openingHoursToday?: string;
            openNow?: boolean;
            /** Format: uuid */
            organisationId?: string;
            /** @enum {string} */
            skipaStatus: "on" | "off";
            storeName: string;
        };
        StreamTicket: {
            /** Format: date-time */
            expiresAt: string;
            /** @description Pass as ?ticket= on GET /v1/stream, where EventSource cannot send X-Skipa-Device. One minute to open the stream; get a new one for every (re)connect. */
            ticket: string;
        };
        SubaccountCreate: {
            accountNumber: string;
            bankCode: string;
        };
        SupportSummary: {
            /** @description Of those, the share whose answer the shopper said helped. */
            chatbotSolvedPct: number | null;
            /** @description Open and escalated to Skipa (HP-13). */
            escalated: number;
            /** Format: date-time */
            from: string;
            medianFirstReplyMinutes: number | null;
            open: number;
            /** @description Help chat questions in 30 days. */
            questions: number;
        };
        SuspendShopper: {
            reason: string;
        };
        SwitchOff: {
            reason: string;
        };
        Template: {
            active: boolean;
            body: string;
            /** @enum {string} */
            channel: "email" | "sms" | "telegram" | "in_app";
            key: string;
            subject?: string | null;
            updatedAt?: string | null;
            updatedByName?: string | null;
            version: number;
        };
        TemplateInput: {
            activate?: boolean;
            body: string;
            subject?: string;
        };
        Ticket: {
            /** Format: uuid */
            branchId: string;
            category: string;
            context?: components["schemas"]["TicketContext"];
            /** Format: date-time */
            createdAt: string;
            escalatedAt?: string | null;
            escalatedToHeadOfficeAt?: string | null;
            firstRepliedAt?: string | null;
            /** Format: date-time */
            firstReplyDueAt?: string;
            /** Format: uuid */
            id: string;
            /** Format: date-time */
            lastMessageAt?: string;
            lastMessagePreview?: string | null;
            orderId?: string | null;
            rating?: number | null;
            resolvedAt?: string | null;
            shopperLabel?: string;
            /** @enum {string} */
            status: "new" | "in_progress" | "waiting_for_shopper" | "resolved";
            storeName?: string;
            subject?: string;
            ticketNumber: string;
            unreadForShopper?: boolean;
        };
        /** @description HP-08: what the shopper's app saw when the ticket was opened. Written once; no contact details. */
        TicketContext: {
            appVersion?: string | null;
            /** Format: date-time */
            capturedAt?: string;
            category?: string;
            chatTranscript?: {
                /** @enum {string} */
                from?: "shopper" | "bot";
                text?: string;
            }[];
            deviceId?: string | null;
            order?: {
                itemCount?: number;
                orderNumber?: string;
                paidAt?: string | null;
                payments?: {
                    /**
                     * Format: int64
                     * @description Amount in kobo (₦1 = 100 kobo).
                     */
                    amountKobo?: number;
                    channel?: string | null;
                    /** Format: date-time */
                    createdAt?: string;
                    reference?: string;
                    status?: string;
                }[];
                receiptNumber?: string | null;
                refund?: {
                    /**
                     * Format: int64
                     * @description Amount in kobo (₦1 = 100 kobo).
                     */
                    amountKobo?: number;
                    status?: string;
                } | null;
                status?: string;
                /**
                 * Format: int64
                 * @description Amount in kobo (₦1 = 100 kobo).
                 */
                totalKobo?: number;
            } | null;
            recentRequestIds?: string[];
            registered?: boolean;
        };
        TicketCreate: {
            /** Format: uuid */
            branchId: string;
            /** @enum {string} */
            category: "payment" | "refund" | "wrong_price" | "exit" | "app" | "other";
            chatTranscript?: {
                /** @enum {string} */
                from: "shopper" | "bot";
                text: string;
            }[];
            /** Format: uuid */
            clientRequestId: string;
            /**
             * Format: email
             * @description Optional (HP-09 v2).
             */
            guestEmail?: string;
            message: string;
            orderId?: string | null;
            recentRequestIds?: string[];
        };
        TicketEscalate: {
            note?: string;
            reason?: string;
        };
        TicketMessage: {
            authorName?: string;
            /** @enum {string} */
            authorType: "shopper" | "store" | "skipa" | "bot" | "system";
            body: string;
            /** Format: date-time */
            createdAt: string;
            /** Format: uuid */
            id: string;
            internalNote?: boolean;
        };
        TicketPatch: {
            /** @enum {string} */
            status: "in_progress" | "waiting_for_shopper" | "resolved";
        };
        TotpEnrollment: {
            otpauthUrl: string;
            secretBase32: string;
        };
        TotpVerify: {
            code: string;
        };
        TourProgress: {
            replay?: boolean;
            /** @enum {string} */
            status: "seen" | "skipped" | "completed";
            stepReached: number;
        };
        UnknownBarcodeBatch: {
            items: {
                barcode: string;
                /** Format: uuid */
                clientEventId: string;
                /** @enum {string} */
                reason: "not_found" | "category_off" | "till_only" | "price_stale" | "missing_weight";
                /** Format: date-time */
                scannedAt: string;
                typed: boolean;
            }[];
        };
        UnmatchedQuestions: {
            data: {
                count: number;
                /** Format: date-time */
                lastAskedAt: string;
                /** @description As asked, with phone numbers, emails, links and long numbers removed. */
                question: string;
            }[];
            /** Format: date-time */
            from: string;
        };
        UploadedAsset: {
            /** Format: uuid */
            assetId: string;
            bytes: number;
            fileName?: string | null;
            height?: number;
            url: string;
            width?: number;
        };
        UserAdmin: {
            activeSessions?: number;
            email: string;
            /** Format: uuid */
            id: string;
            lastSignInAt?: string | null;
            name: string;
            organisationName?: string | null;
            /** @enum {string} */
            role: "exit_checker" | "store_manager" | "head_office_admin" | "super_admin" | "support_agent";
            status: string;
        };
        UserSummary: {
            all: number;
            /** @description People signed in somewhere now. */
            liveSessions: number;
            pending: number;
            skipaTeam: number;
            suspended: number;
        };
        ViewAsGrant: {
            /** Format: date-time */
            expiresAt: string;
            token: string;
        };
        ViewAsRequest: {
            branchId?: string | null;
            /** Format: uuid */
            organisationId: string;
            reason: string;
        };
        VisitedStore: {
            /** Format: uuid */
            lastBranchId?: string;
            /** Format: date-time */
            lastVisitAt: string;
            logoUrl?: string | null;
            /** Format: uuid */
            organisationId: string;
            storeName: string;
        };
        WeightEntry: {
            actualWeightGrams: number;
        };
        WeightResult: {
            deltaBps: number;
            requiresFullCheck: boolean;
            withinTolerance: boolean;
        };
    };
    responses: {
        /** @description Validation failed */
        E400: {
            headers: {
                "X-Request-Id": components["headers"]["RequestId"];
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "SYS-400",
                 *         "message": "body/items/0/quantity must be >= 1",
                 *         "userMessage": "Something in that request wasn't right.",
                 *         "requestId": "91c0-44ad"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Not signed in or session expired */
        E401: {
            headers: {
                "X-Request-Id": components["headers"]["RequestId"];
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "AUTH-001",
                 *         "message": "session expired",
                 *         "userMessage": "Please sign in again.",
                 *         "requestId": "91c0-44ad"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Not allowed for this role, branch or organisation */
        E403: {
            headers: {
                "X-Request-Id": components["headers"]["RequestId"];
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "AUTH-005",
                 *         "message": "branch not assigned",
                 *         "userMessage": "You don't have access to this branch.",
                 *         "requestId": "91c0-44ad"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Not found */
        E404: {
            headers: {
                "X-Request-Id": components["headers"]["RequestId"];
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "SYS-404",
                 *         "message": "not found",
                 *         "userMessage": "We couldn't find that.",
                 *         "requestId": "91c0-44ad"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Conflict: state changed, price changed, or idempotency key reused with a different body */
        E409: {
            headers: {
                "X-Request-Id": components["headers"]["RequestId"];
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "CART-006",
                 *         "message": "prices changed",
                 *         "userMessage": "Some prices changed. Check your cart before paying.",
                 *         "requestId": "91c0-44ad"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Business rule refused the request (e.g. cart over the branch limit, payment method off, flagged items not ticked) */
        E422: {
            headers: {
                "X-Request-Id": components["headers"]["RequestId"];
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "CART-004",
                 *         "message": "cart over the branch limit",
                 *         "userMessage": "Your cart is over ₦150,000. Pay for the rest at a till.",
                 *         "requestId": "91c0-44ad"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Rate limited */
        E429: {
            headers: {
                "X-Request-Id": components["headers"]["RequestId"];
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "AUTH-004",
                 *         "message": "too many attempts",
                 *         "userMessage": "Too many tries. Wait 15 minutes and try again.",
                 *         "requestId": "91c0-44ad"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Unexpected error */
        E500: {
            headers: {
                "X-Request-Id": components["headers"]["RequestId"];
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "SYS-500",
                 *         "message": "unexpected",
                 *         "userMessage": "Something went wrong on our side.",
                 *         "requestId": "91c0-44ad"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description Temporarily unavailable (payments unavailable: pay at the till) */
        E503: {
            headers: {
                "X-Request-Id": components["headers"]["RequestId"];
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "error": {
                 *         "code": "PAY-001",
                 *         "message": "payments are unavailable; pay at the till",
                 *         "userMessage": "We can't confirm payments right now. Please pay at the till.",
                 *         "requestId": "91c0-44ad"
                 *       }
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
    };
    parameters: {
        /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
        IdempotencyKey: string;
        /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
        RequestId: string;
    };
    requestBodies: never;
    headers: {
        /** @description Request ID (also in logs, errors and Paystack metadata). */
        RequestId: string;
    };
    pathItems: never;
};
export type $defs = Record<string, never>;
export interface operations {
    healthLive: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Health"];
                };
            };
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    healthReady: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Health"];
                };
            };
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listPlatformAlerts: {
        parameters: {
            query?: {
                cursor?: string;
                status?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageAlert"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    ackPlatformAlert: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                alertId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getPlatformReport: {
        parameters: {
            query?: {
                from?: string;
                to?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                report: "growth" | "engagement" | "conversion" | "revenue" | "product_health" | "store_comparison" | "skipa_home" | "loss";
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Report"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getAuditLog: {
        parameters: {
            query?: {
                action?: string;
                cursor?: string;
                from?: string;
                organisationId?: string;
                /** @description Free text: action, reason, who, store or type; a target ID exactly. */
                q?: string;
                to?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageAuditEntry"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listBanks: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Bank"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
            503: components["responses"]["E503"];
        };
    };
    listBilling: {
        parameters: {
            query?: {
                /** @description YYYY-MM */
                month?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BillingStatement"][];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    adminSwitchBranch: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                branchId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlatformSwitch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BranchPublic"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listAllBranding: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BrandingVersion"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getReserve: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReserveSummary"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    addReserveEntry: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReserveEntryCreate"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReserveSummary"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listDisputes: {
        parameters: {
            query?: {
                cursor?: string;
                status?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageDispute"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    resubmitEvidence: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                disputeId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Accepted */
            202: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Dispute"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listErrors: {
        parameters: {
            query?: {
                /** @description Browser name, e.g. Chrome. */
                browser?: string;
                from?: string;
                module?: string;
                organisationId?: string;
                release?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorSummary"][];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getLatestError: {
        parameters: {
            query?: {
                organisationId?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                code: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorEvent"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    resolveError: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                code: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ErrorResolve"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorEvent"] | null;
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getErrorsSummary: {
        parameters: {
            query?: {
                /** @description A WAT date or an ISO time; default 7 days back. */
                from?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorsSummary"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createAdminExport: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExportCreate"];
            };
        };
        responses: {
            /** @description Accepted */
            202: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Export"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getAdminExport: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                exportId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Export"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listPlatformFaqs: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Faq"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createPlatformFaq: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FaqInput"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Faq"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updatePlatformFaq: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                faqId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FaqInput"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Faq"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listFlags: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureFlag"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updateFlag: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                flagKey: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FeatureFlagPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureFlag"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getServiceHealth: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ServiceHealth"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getLoyalty: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoyaltyRules"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    saveLoyalty: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoyaltyRules"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoyaltyRules"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getOrderTrace: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                orderId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReceiptTrace"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listOrganisations: {
        parameters: {
            query?: {
                cursor?: string;
                q?: string;
                status?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageOrganisation"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createOrganisation: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrganisationCreate"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Organisation"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getOrganisation: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                organisationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Organisation"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updateOrganisation: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                organisationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrganisationPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Organisation"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listAdminBranches: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                organisationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminBranch"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createBranch: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                organisationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BranchCreate"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BranchPublic"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    resetBranding: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                organisationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SwitchOff"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BrandingVersion"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getOnboarding: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                organisationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OnboardingChecklist"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updateOnboardingStep: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                organisationId: string;
                stepKey: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OnboardingStepUpdate"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OnboardingChecklist"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    changePlan: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                organisationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlanChange"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Organisation"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    configurePos: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                organisationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PosConnectionInput"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PosHealth"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createSubaccount: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                organisationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubaccountCreate"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Organisation"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getOverview: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LiveSnapshot"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    requestPersonalDataAccess: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PersonalDataAccessRequest"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonalDataAccessGrant"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    platformSwitch: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlatformSwitch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listReceivables: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receivable"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    recordReceivablePayment: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                organisationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReceivablePaymentRequest"];
            };
        };
        responses: {
            /** @description OK */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receivable"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listPlatformRecon: {
        parameters: {
            query?: {
                date?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReconDay"][];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listAdminReconItems: {
        parameters: {
            query?: {
                cause?: string;
                cursor?: string;
                organisationId?: string;
                status?: "open" | "resolved";
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageReconItem"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    runPlatformRecon: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReconRunRequest"];
            };
        };
        responses: {
            /** @description OK */
            202: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReconRunQueued"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listAdminRefunds: {
        parameters: {
            query?: {
                cursor?: string;
                liability?: "store" | "skipa";
                organisationId?: string;
                /** @description Comma-separated statuses. */
                status?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageRefund"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getPlatformSettings: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlatformSettings"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updatePlatformSettings: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlatformSettings"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlatformSettings"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    searchShoppers: {
        parameters: {
            query?: {
                cursor?: string;
                phone?: string;
                receiptNumber?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageShopperAdmin"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getShopper: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                shopperId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShopperAdmin"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listShopperOrders: {
        parameters: {
            query?: {
                cursor?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                shopperId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageReceiptListItem"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    suspendShopper: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                shopperId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SuspendShopper"];
            };
        };
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listStandardCategories: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StandardCategory"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createStandardCategory: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StandardCategory"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StandardCategory"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updateStandardCategory: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                categoryId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StandardCategoryPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StandardCategory"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getSupportSummary: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupportSummary"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listAllTickets: {
        parameters: {
            query?: {
                cursor?: string;
                escalated?: boolean;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageTicket"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getAdminTicket: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                ticketId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminTicketDetail"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listTemplates: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Template"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    saveTemplate: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                channel: string;
                templateKey: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TemplateInput"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Template"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listTransactions: {
        parameters: {
            query?: {
                channel?: "card" | "bank_transfer" | "ussd";
                cursor?: string;
                from?: string;
                organisationId?: string;
                q?: string;
                status?: string;
                to?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageReceiptListItem"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listUsers: {
        parameters: {
            query?: {
                cursor?: string;
                q?: string;
                role?: string;
                scope?: "skipa_team" | "live_sessions";
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageUserAdmin"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    inviteSkipaTeamMember: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SkipaTeamInvite"];
            };
        };
        responses: {
            /** @description OK */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UserAdmin"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    endUserSessions: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                userId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EndSessions"];
            };
        };
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getUserSummary: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UserSummary"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    startViewAs: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ViewAsRequest"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ViewAsGrant"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    handOver: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getInvite: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                token: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InviteInfo"];
                };
            };
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    requestOtp: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OtpRequest"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OtpChallenge"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    verifyOtp: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OtpVerify"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Session"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    registerShopper: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShopperRegistration"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Session"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    verifySecondStep: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TotpVerify"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Session"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    enrolSecondStep: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TotpEnrollment"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getSession: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffMe"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listMySessions: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionInfo"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    revokeMySession: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    signOut: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getBranchPublic: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                branchId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BranchPublic"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getCatalogue: {
        parameters: {
            query?: {
                /** @description Return 304 if unchanged */
                sinceVersion?: number;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                branchId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Catalogue"];
                };
            };
            /** @description Not modified (ETag / sinceVersion) */
            304: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    checkIn: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CheckInRequest"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShoppingSession"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    registerDevice: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeviceRegistration"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Device"];
                };
            };
            400: components["responses"]["E400"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    ingestEvents: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EventBatch"];
            };
        };
        responses: {
            /** @description Accepted */
            202: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getExitCheck: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                checkId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExitDecision"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    completeCheck: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                checkId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExitComplete"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExitCheck"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            422: components["responses"]["E422"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    recordWeight: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                checkId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WeightEntry"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WeightResult"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    exitHeartbeat: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Heartbeat"];
            };
        };
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    exitLookup: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExitLookup"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExitDecision"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    shiftSummary: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShiftSummary"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    downloadExport: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                exportId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listSuggestedFaqs: {
        parameters: {
            query?: {
                /** @description Omit for Skipa FAQs */
                branchId?: string;
                orderId?: string;
                screen?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Faq"][];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    matchFaq: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FaqMatchRequest"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FaqMatch"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    sendHelpFeedback: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                questionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["HelpFeedback"];
            };
        };
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getMe: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShopperProfile"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updateMe: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShopperPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShopperProfile"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listDataRequests: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DataRequest"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createDataRequest: {
        parameters: {
            query?: {
                /** @description export | delete */
                type?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DataRequest"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    downloadDataRequest: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                requestId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": string;
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getNotificationPrefs: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationPreference"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    setNotificationPrefs: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NotificationPreference"][];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationPreference"][];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listMyReceipts: {
        parameters: {
            query?: {
                cursor?: string;
                limit?: number;
                /** @description Filter by store */
                organisationId?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageReceiptListItem"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getMyRefund: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                refundId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Refund"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getStars: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Stars"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listMyTickets: {
        parameters: {
            query?: {
                cursor?: string;
                limit?: number;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageTicket"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listVisitedStores: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VisitedStore"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    sentryTunnel: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateOrder"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Order"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            422: components["responses"]["E422"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
            503: components["responses"]["E503"];
        };
    };
    getOrder: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                orderId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Order"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    startPayment: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                orderId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StartPayment"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentAttempt"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            422: components["responses"]["E422"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
            503: components["responses"]["E503"];
        };
    };
    nudgeVerify: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                orderId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Accepted */
            202: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Order"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    paymentReturn: {
        parameters: {
            query?: {
                /** @description Paystack reference */
                reference?: string;
                /** @description Paystack reference */
                trxref?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Redirect */
            302: {
                headers: {
                    Location?: string;
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getReceipt: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                receiptId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    emailReceipt: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                receiptId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EmailReceipt"];
            };
        };
        responses: {
            /** @description Accepted */
            202: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    rateVisit: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                receiptId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Rating"];
            };
        };
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    requestRefund: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                receiptId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RefundRequest"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Refund"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    syncCart: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CartSnapshot"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CartQuote"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    endSession: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    reportUnknownBarcodes: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UnknownBarcodeBatch"];
            };
        };
        responses: {
            /** @description Accepted */
            202: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getAdminAccessLog: {
        parameters: {
            query?: {
                cursor?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageAdminAccessEntry"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listStoreAlerts: {
        parameters: {
            query?: {
                /** @description One branch: its alerts and store-wide ones (the branch chosen in the top bar). */
                branchId?: string;
                cursor?: string;
                status?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageAlert"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    ackStoreAlert: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                alertId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getStoreReport: {
        parameters: {
            query?: {
                branchId?: string;
                from?: string;
                /** @description hour|day|week */
                granularity?: string;
                to?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                report: "traffic" | "funnel" | "sales" | "products" | "exit_loss" | "payments" | "shoppers" | "support";
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Report"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getStoreAuditLog: {
        parameters: {
            query?: {
                action?: string;
                cursor?: string;
                from?: string;
                to?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageAuditEntry"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    recordBaseline: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Baseline"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    toggleBranchCategory: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                branchId: string;
                categoryId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BranchCategoryToggle"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Category"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getPaymentChannelStats: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                branchId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentChannelStats"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listQrCodes: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                branchId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QrCode"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createQrCode: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                branchId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["QrCodeCreate"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QrCode"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getBranchSettings: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                branchId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BranchSettings"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updateBranchSettings: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                branchId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SettingsPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BranchSettings"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    switchOffBranch: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                branchId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SwitchOff"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BranchPublic"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    switchOnBranch: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                branchId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SwitchOff"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BranchPublic"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getBranding: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BrandingVersion"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    uploadBrandAsset: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    file: string;
                    kind?: string;
                };
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UploadedAsset"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    saveBrandingDraft: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BrandingDraft"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BrandingVersion"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    publishBranding: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BrandingVersion"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    restoreBranding: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                versionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BrandingVersion"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listCategories: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Category"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createCustomCategory: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CategoryCreate"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Category"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updateCategory: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                categoryId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CategoryPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Category"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listStoreDataRequests: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DataRequest"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listStoreDisputes: {
        parameters: {
            query?: {
                /** @description One branch (the branch chosen in the top bar); omit for every branch you see. */
                branchId?: string;
                cursor?: string;
                status?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageDispute"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listExitChecks: {
        parameters: {
            query?: {
                branchId?: string;
                checkerId?: string;
                cursor?: string;
                from?: string;
                /** @description Part of the receipt number or the checker’s name, any case. */
                q?: string;
                /** @description A check result, or open for checks not finished yet. */
                result?: string;
                to?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageExitCheck"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    resolveExitMismatch: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                checkId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExitMismatchResolve"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExitCheck"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listCheckerSignals: {
        parameters: {
            query?: {
                branchId?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CheckerSignal"][];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getExitLogSummary: {
        parameters: {
            query?: {
                branchId?: string;
                /** @description Adds fastestFlagged for this checker; the figures always cover everyone. */
                checkerId?: string;
                from?: string;
                to?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExitLogSummary"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listStoreExports: {
        parameters: {
            query?: {
                cursor?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageExport"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createExport: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExportCreate"];
            };
        };
        responses: {
            /** @description Accepted */
            202: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Export"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getExport: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                exportId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Export"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listStoreFaqs: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Faq"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createStoreFaq: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FaqInput"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Faq"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updateStoreFaq: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                faqId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FaqInput"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Faq"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    deleteStoreFaq: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                faqId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    testFaqMatch: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FaqTestMatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FaqMatch"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listUnmatchedQuestions: {
        parameters: {
            query?: {
                /** @description One branch; omit for every branch you see. */
                branchId?: string;
                /** @description First day (WAT); default 7 days ago, at most 30 days back. */
                from?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UnmatchedQuestions"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getLive: {
        parameters: {
            query?: {
                /** @description Omit for all branches (head office) */
                branchId?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LiveSnapshot"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listLiveActivity: {
        parameters: {
            query?: {
                /** @description Omit for all your branches (head office: every branch). */
                branchId?: string;
                /** @description Default: the start of today (Lagos); at most 7 days back. */
                since?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LiveActivity"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listShoppersNow: {
        parameters: {
            query?: {
                /** @description Omit for all your branches (head office: every branch). */
                branchId?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LiveShoppers"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    recordLossCount: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LossCount"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getLossReport: {
        parameters: {
            query?: {
                weekStart?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Report"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getPayoutReport: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                date: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PayoutReport"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getPosFile: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                posFileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PosFile"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listPosFiles: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PosFile"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    uploadPosFile: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    file: string;
                    kind?: string;
                };
            };
        };
        responses: {
            /** @description Accepted */
            202: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PosFile"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    confirmPosFile: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    downloadPosFile: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getPosHealth: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PosHealth"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listProducts: {
        parameters: {
            query?: {
                categoryId?: string;
                cursor?: string;
                q?: string;
                /** @description One readiness or several, comma-separated (missing_weight,missing_barcode). not_ready means what the product itself lacks: missing_barcode, missing_weight, sold_by_weight, variable_price. */
                readiness?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageProduct"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updateProduct: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                productId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProductPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Product"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    importWeights: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    file: string;
                    kind?: string;
                };
            };
        };
        responses: {
            /** @description Accepted */
            202: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PosFile"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getQrSign: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                qrCodeId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QrSign"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    qrSignPdf: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                qrCodeId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/pdf": string;
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listReceipts: {
        parameters: {
            query?: {
                branchId?: string;
                channel?: string;
                cursor?: string;
                /** @description date */
                from?: string;
                limit?: number;
                maxKobo?: number;
                minKobo?: number;
                /** @description Receipt, order or payment reference (prefix); also an amount in naira (8950, ₦8,950 or 8950.50 matches the total), and exactly 4 digits also match the end of the shopper’s masked phone number. */
                q?: string;
                status?: string;
                /** @description date */
                to?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageReceiptListItem"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getReceiptTrace: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                receiptId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReceiptTrace"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listReconDays: {
        parameters: {
            query?: {
                branchId?: string;
                from?: string;
                to?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReconDay"][];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listReconItems: {
        parameters: {
            query?: {
                cursor?: string;
                date?: string;
                status?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageReconItem"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    resolveReconItem: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReconResolve"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReconItem"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    retryPosting: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Accepted */
            202: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getReconSummary: {
        parameters: {
            query?: {
                branchId?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReconSummary"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listRefunds: {
        parameters: {
            query?: {
                branchId?: string;
                cursor?: string;
                status?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageRefund"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createStoreRefund: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StoreRefundCreate"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Refund"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    approveRefund: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                refundId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RefundDecision"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Refund"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    declineRefund: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                refundId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RefundDecline"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Refund"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    recordRefundPayment: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                refundId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RefundPaymentRecord"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Refund"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getShiftClose: {
        parameters: {
            query?: {
                /** @description required */
                branchId?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                date: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShiftClose"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listStoreShoppers: {
        parameters: {
            query?: {
                branchId?: string;
                cursor?: string;
                starRange?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageShopperForStore"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listStaff: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffMember"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    removeStaff: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                userId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["StaffRemoval"];
            };
        };
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updateStaff: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                userId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StaffPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffMember"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    cancelInvite: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                userId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["StaffRemoval"];
            };
        };
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    resendInvite: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                userId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listStaffSessions: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                userId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionInfo"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    endStaffSession: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                sessionId: string;
                userId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["StaffRemoval"];
            };
        };
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    inviteStaff: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StaffInvite"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffMember"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listInbox: {
        parameters: {
            query?: {
                branchId?: string;
                cursor?: string;
                late?: boolean;
                status?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageTicket"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    getInboxTicket: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                ticketId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Ticket"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    updateTicket: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                ticketId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TicketPatch"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Ticket"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    escalateTicket: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                ticketId: string;
            };
            cookie?: never;
        };
        /** @description What went wrong and a note for Skipa; optional so older clients still work. */
        requestBody?: {
            content: {
                "application/json": components["schemas"]["TicketEscalate"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Ticket"];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    searchStores: {
        parameters: {
            query?: {
                /** @description Max 50 */
                limit?: number;
                /** @description Name or area */
                q?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StoreSearchResult"][];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    stream: {
        parameters: {
            query?: {
                /** @description Comma list, e.g. order:<id>,branch:<id> */
                channels?: string;
                /** @description Resume */
                lastEventId?: string;
                /** @description From POST /v1/stream/tickets, for guests: EventSource cannot send X-Skipa-Device. Valid for one minute. */
                ticket?: string;
            };
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": string;
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createStreamTicket: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StreamTicket"];
                };
            };
            401: components["responses"]["E401"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    createTicket: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TicketCreate"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Ticket"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    listTicketMessages: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                ticketId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TicketMessage"][];
                };
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    postTicketMessage: {
        parameters: {
            query?: never;
            header: {
                /** @description Required. Same key + same body within 24 h returns the original response (CS-03, PY-01). */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                ticketId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MessageCreate"];
            };
        };
        responses: {
            /** @description Created */
            201: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TicketMessage"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    rateSupport: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                ticketId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Rating"];
            };
        };
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    saveTourProgress: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                tourKey: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TourProgress"];
            };
        };
        responses: {
            /** @description No content */
            204: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    paystackWebhook: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    posPush: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                connectorKey: string;
                organisationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Accepted */
            202: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    emailEvents: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
    smsDeliveryReport: {
        parameters: {
            query?: never;
            header?: {
                /** @description Optional client-generated ID; the edge generates one if absent (ER-03). */
                "X-Request-Id"?: components["parameters"]["RequestId"];
            };
            path: {
                provider: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    "X-Request-Id": components["headers"]["RequestId"];
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            429: components["responses"]["E429"];
            500: components["responses"]["E500"];
        };
    };
}
