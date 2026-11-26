export function isDependenciesLiveUntouched(message: string): boolean {
  return /live version untouched/i.test(message)
}