// Exécute les mêmes assertions par le point d'entrée de développement et son proxy.
process.argv.push('--vite')
await import('./e2e-complet.mjs')
