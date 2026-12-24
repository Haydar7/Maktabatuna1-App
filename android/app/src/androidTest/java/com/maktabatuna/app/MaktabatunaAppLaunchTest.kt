package com.maktabatuna.app

import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Verifies real app launch, package identity, WebView initialization, and
 * registration of ALL 7 native Capacitor plugins on MainActivity.
 */
@RunWith(AndroidJUnit4::class)
class MaktabatunaAppLaunchTest {

    private val expectedPlugins = listOf(
        "MaktabatunaSAF",
        "MaktabatunaExport",
        "MaktabatunaPrint",
        "MaktabatunaDevice",
        "MaktabatunaTTS",
        "MaktabatunaOCR",
        "MaktabatunaLlama"
    )

    @Test
    fun appContextAndAllSevenPluginsLoadOnMainActivity() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        assertEquals("com.maktabatuna.app", ctx.packageName)

        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val pluginMissing = mutableListOf<String>()
            val webViewUrlRef = AtomicReference<String?>(null)
            val webViewPresentRef = AtomicReference(false)
            val jsTitleRef = AtomicReference<String?>(null)

            scenario.onActivity { activity ->
                val bridge = activity.bridge
                assertNotNull("Capacitor Bridge must be initialized", bridge)
                for (name in expectedPlugins) {
                    val handle = bridge.getPlugin(name)
                    if (handle == null) pluginMissing.add(name)
                }
                val wv: WebView? = bridge.webView
                webViewPresentRef.set(wv != null)
                webViewUrlRef.set(wv?.url)
            }

            assertTrue("Missing native plugins: $pluginMissing", pluginMissing.isEmpty())
            assertTrue("WebView must be attached", webViewPresentRef.get())

            // Wait briefly for WebView DOM & Maktabatuna modular HTML to finish loading
            val latch = CountDownLatch(1)
            val deadline = System.currentTimeMillis() + 15_000L
            while (System.currentTimeMillis() < deadline) {
                scenario.onActivity { activity ->
                    val wv = activity.bridge?.webView ?: return@onActivity
                    wv.evaluateJavascript("document.readyState + '|' + (!!window.MaktabatunaToolRegistry) + '|' + (!!window.MaktabatunaAiBranches)") { res ->
                        val clean = res?.trim('"') ?: ""
                        if (clean.startsWith("complete|true|true") || clean.startsWith("interactive|true|true")) {
                            jsTitleRef.set(clean)
                            latch.countDown()
                        }
                    }
                }
                if (latch.await(400, TimeUnit.MILLISECONDS)) break
            }
            assertNotNull(
                "WebView did not finish loading core Maktabatuna modules (lastUrl=${webViewUrlRef.get()})",
                jsTitleRef.get()
            )
        }
    }
}
