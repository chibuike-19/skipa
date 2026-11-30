// The part of @paystack/inline-js (2.28.2, no bundled types) the pay screen uses.
declare module '@paystack/inline-js' {
  export interface ResumeCallbacks {
    onSuccess?: (tx: { id: number; reference: string; message: string }) => void;
    onCancel?: () => void;
    onLoad?: (tx: { id: number; accessCode: string }) => void;
    onError?: (error: { message: string }) => void;
  }
  export default class PaystackPop {
    resumeTransaction(accessCode: string, callbacks?: ResumeCallbacks): unknown;
  }
}
