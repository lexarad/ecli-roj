// Script clásico, no módulo: si el navegador no admite las expresiones del
// verificador (lookbehind, Safari anterior a 16.4), el módulo no llega a cargar
// y la página se quedaría muda. Esto se ejecuta antes y lo dice.
;(function (global) {
  'use strict'
  var AVISO_SOPORTE =
    'Este navegador no puede ejecutar el verificador: le faltan las expresiones regulares ' +
    'que usa (Safari 16.4 o posterior, o la versión actual de Chrome, Firefox o Edge). ' +
    'Ninguna cita se ha comprobado.'

  function admiteLookbehind(RegExpDelEntorno) {
    try {
      return new RegExpDelEntorno('(?<![A-Z])b', 'i').test('1b')
    } catch (e) {
      return false
    }
  }

  function avisar(doc) {
    var resumen = doc.getElementById('verificador-resumen')
    if (!resumen) return
    resumen.className = 'verif-summary alerta'
    resumen.textContent = AVISO_SOPORTE
  }

  if (global.document && !admiteLookbehind(global.RegExp)) avisar(global.document)
})(this)
