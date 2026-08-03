/**
 * Upper bound shared by the LSTM selector and navigation guard.
 *
 * The backend enforces the same limit at every training endpoint so the
 * persisted teaching audit can always retain the complete feature contract.
 */
export const MAX_LSTM_ADDITIONAL_FEATURES = 64;
