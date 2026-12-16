package fr.onedrop3d.printforge

import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // La page reste hors des barres du système, de l'encoche et du clavier : toutes les WebView ne donnent pas
    // env(safe-area-inset-*) en plein écran (Android 15 et plus l'imposent à une application qui cible 35 et plus)
    ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { vue, encarts ->
      val b = encarts.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      vue.setPadding(b.left, b.top, b.right, b.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }
}
