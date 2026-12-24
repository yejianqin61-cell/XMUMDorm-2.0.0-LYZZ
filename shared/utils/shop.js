/** 金额一律是马币整数分 */
export const money = (cents) => `RM ${(cents / 100).toFixed(2)}`;
