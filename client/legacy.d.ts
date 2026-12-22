declare module '*.js'
interface Window {
  boundlessPath: string
  boundlessActor?: string
  boundlessPref: string
  boundlessName: (id: string) => string
}
declare module '*.css'
