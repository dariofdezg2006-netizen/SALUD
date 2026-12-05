# Salud

App web (PWA) para llevar un registro diario de salud pensado para boxeo: sueño, entrenos (asaltos, RPE, carga, sparring), comida con foto, peso frente a la categoría, estado diario y chequeo de síntomas en la cabeza tras el sparring.

- Sin servidor ni cuentas: todo se guarda en el propio móvil (localStorage + IndexedDB para fotos). Exporta copias desde Ajustes.
- Funciona sin conexión (service worker).
- Instalar en iPhone: abrir la URL en Safari → Compartir → Añadir a pantalla de inicio.

## Desarrollo
Es HTML/CSS/JS sin dependencias. Para probar en local: `python3 -m http.server` y abrir http://localhost:8000.
Al cambiar archivos, sube `VERSION` en `sw.js` para que los móviles reciban la actualización.

## Próximas fases
1. Foto → IA: extraer peso de la foto de la báscula y macros aproximados de la comida.
2. Modo campamento / corte de peso con plan de bajada.
3. Informe semanal con recomendaciones generadas por IA.
