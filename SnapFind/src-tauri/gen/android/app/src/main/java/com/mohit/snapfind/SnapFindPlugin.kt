package com.mohit.snapfind

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.StatFs
import android.provider.DocumentsContract
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import kotlin.math.max

/**
 * Storage Access Framework folder import for SnapFind.
 *
 * Android's `ACTION_OPEN_DOCUMENT_TREE` is the only way to let the user pick a
 * whole folder (Camera, WhatsApp, Download, …) without `MANAGE_EXTERNAL_STORAGE`.
 * Tauri's dialog plugin only implements single-file `ACTION_GET_CONTENT`, so the
 * tree picker lives here.
 *
 * Picked trees are persisted (`takePersistableUriPermission`), which keeps the
 * folder readable after a restart and lets the library re-scan it later. Files
 * are copied into app-private storage (`filesDir/imports/<folder>/…`) because
 * Rust's `walkdir`/`image` crates cannot read `content://` URIs. The copy is
 * downscaled by default (longest edge `maxDimension`, JPEG `quality`) so a
 * large gallery folder does not exhaust the phone's free space; the gallery
 * originals are never touched.
 */
@TauriPlugin
class SnapFindPlugin(private val activity: Activity) : Plugin(activity) {

    companion object {
        private const val MAX_DEPTH = 12
        private const val TREE_MARKER = ".snapfind-tree"
        private const val IMAGE_EXTENSIONS =
            "jpg,jpeg,png,webp,gif,bmp,tif,tiff,heic,heif"
    }

    @InvokeArg
    class PickFolderArgs

    @InvokeArg
    class ImportFolderArgs {
        lateinit var uri: String
        var folderName: String? = null
        var maxDimension: Int = 2048
        var quality: Int = 85
    }

    @InvokeArg
    class ReleaseFolderArgs {
        lateinit var uri: String
    }

    @InvokeArg
    class RecognizeTextArgs {
        lateinit var path: String
        var languages: ArrayList<String>? = null
    }

    @Command
    fun pickFolder(invoke: Invoke) {
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
                addFlags(Intent.FLAG_GRANT_PREFIX_URI_PERMISSION)
            }
            startActivityForResult(invoke, intent, "folderPicked")
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Could not open the folder picker")
        }
    }

    @ActivityCallback
    fun folderPicked(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            invoke.reject("cancelled")
            return
        }
        val uri = result.data?.data
        if (uri == null) {
            invoke.reject("cancelled")
            return
        }
        try {
            activity.contentResolver.takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION,
            )
        } catch (_: Exception) {
            // Some providers do not offer persistable grants; the copy still
            // works for this session, so this is not fatal.
        }
        val out = JSObject()
        out.put("uri", uri.toString())
        out.put("name", displayName(uri))
        invoke.resolve(out)
    }

    /**
     * Copy every supported image below the picked tree into app storage.
     *
     * Returns `{ folder, paths, skipped, bytes, availableBytes }`. `paths` are
     * absolute local files ready for `import_files`.
     */
    @Command
    fun importFolder(invoke: Invoke) {
        val args = invoke.parseArgs(ImportFolderArgs::class.java)
        val treeUri = Uri.parse(args.uri)
        val folderName = sanitize(args.folderName ?: displayName(treeUri))
        val maxDimension = args.maxDimension.coerceIn(0, 8192)
        val quality = args.quality.coerceIn(40, 100)

        // Fail early rather than leaving a half-written import when the device
        // is nearly full. 0 means "unknown", so it is not treated as an error.
        val free = availableBytes()
        if (free > 0L && free < 64L * 1024L * 1024L) {
            invoke.reject("Not enough free storage to import this folder")
            return
        }

        try {
            val destRoot = uniqueDestRoot(File(activity.filesDir, "imports"), folderName, treeUri)

            val paths = ArrayList<String>()
            var skipped = 0
            var bytes = 0L
            var visited = 0

            fun walk(docId: String, relative: String, depth: Int) {
                if (depth > MAX_DEPTH || visited > 20000) return
                for (entry in children(treeUri, docId)) {
                    visited += 1
                    if (entry.name.startsWith(".")) continue
                    if (entry.isDirectory) {
                        walk(entry.documentId, joinRelative(relative, entry.name), depth + 1)
                        continue
                    }
                    if (!isSupportedImage(entry.name, entry.mimeType)) continue

                    val target = File(destRoot, joinRelative(relative, entry.name))
                    // Re-scans must not re-encode every photo: the copy is
                    // already current when its modified time matches the source.
                    if (target.isFile && entry.lastModified > 0L &&
                        target.lastModified() == entry.lastModified
                    ) {
                        bytes += target.length()
                        paths.add(target.absolutePath)
                        continue
                    }
                    target.parentFile?.mkdirs()
                    val written = copyDocument(treeUri, entry, target, maxDimension, quality)
                    if (written <= 0L) {
                        skipped += 1
                        target.delete()
                        continue
                    }
                    if (entry.lastModified > 0L) target.setLastModified(entry.lastModified)
                    bytes += written
                    paths.add(target.absolutePath)
                }
            }

            walk(DocumentsContract.getTreeDocumentId(treeUri), "", 0)

            val out = JSObject()
            out.put("folder", destRoot.name)
            out.put("paths", JSArray.from(paths.toTypedArray()))
            out.put("skipped", skipped)
            out.put("bytes", bytes)
            out.put("availableBytes", availableBytes())
            invoke.resolve(out)
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Could not read the selected folder")
        }
    }

    /** Release a persisted tree grant when the user removes the folder. */
    @Command
    fun releaseFolder(invoke: Invoke) {
        val args = invoke.parseArgs(ReleaseFolderArgs::class.java)
        try {
            activity.contentResolver.releasePersistableUriPermission(
                Uri.parse(args.uri),
                Intent.FLAG_GRANT_READ_URI_PERMISSION,
            )
        } catch (_: Exception) {
            // Nothing to release.
        }
        invoke.resolve()
    }

    /** Free bytes in app storage, used for the pre-import space check. */
    @Command
    fun freeSpace(invoke: Invoke) {
        val out = JSObject()
        out.put("availableBytes", availableBytes())
        invoke.resolve(out)
    }

    /**
     * ML Kit bundled OCR for one local image file.
     *
     * This replaces `tauri-plugin-device-ai-apis` on Android: on-device
     * testing (2026-12-15) showed its backend failing every job with a
     * generic "Platform error", leaving the library at 0 indexed. ML Kit's
     * bundled models run fully offline — no Play-services model download at
     * runtime — which keeps the local-first promise.
     *
     * One recognizer runs per script present in `languages` (Latin,
     * Devanagari, Chinese, Japanese, Korean); results are merged in request
     * order. Returns `{ text, blocks: [{text, x, y, w, h, confidence?}] }`
     * with coordinates normalized to 0.0–1.0.
     */
    @Command
    fun recognizeText(invoke: Invoke) {
        val args = invoke.parseArgs(RecognizeTextArgs::class.java)
        val bitmap = decodeBounded(File(args.path))
        if (bitmap == null) {
            invoke.reject("Could not decode image for OCR: ${args.path}")
            return
        }
        val image = InputImage.fromBitmap(bitmap, 0)
        val scripts = scriptsFor(args.languages ?: arrayListOf("en"))
        val blocks = ArrayList<JSObject>()
        val texts = ArrayList<String>()

        fun runScript(index: Int) {
            if (index >= scripts.size) {
                bitmap.recycle()
                val out = JSObject()
                out.put("text", texts.joinToString("\n"))
                out.put("blocks", JSArray.from(blocks.toTypedArray()))
                invoke.resolve(out)
                return
            }
            val recognizer = recognizerFor(scripts[index])
            recognizer.process(image)
                .addOnSuccessListener { visionText ->
                    for (block in visionText.textBlocks) {
                        val rect = block.boundingBox
                        val item = JSObject()
                        item.put("text", block.text)
                        item.put("x", normalized(rect?.left, bitmap.width))
                        item.put("y", normalized(rect?.top, bitmap.height))
                        item.put("w", normalized(rect?.width(), bitmap.width))
                        item.put("h", normalized(rect?.height(), bitmap.height))
                        block.lines.firstOrNull()?.confidence?.let { confidence ->
                            item.put("confidence", confidence.toDouble())
                        }
                        blocks.add(item)
                    }
                    if (visionText.text.isNotBlank()) texts.add(visionText.text)
                    recognizer.close()
                    runScript(index + 1)
                }
                .addOnFailureListener { ex ->
                    recognizer.close()
                    bitmap.recycle()
                    invoke.reject(ex.message ?: "ML Kit OCR failed")
                }
        }
        runScript(0)
    }

    private enum class OcrScript { LATIN, DEVANAGARI, CHINESE, JAPANESE, KOREAN }

    private fun scriptsFor(languages: List<String>): List<OcrScript> {
        val out = LinkedHashSet<OcrScript>()
        for (tag in languages) {
            val primary = tag.lowercase().substringBefore('-').substringBefore('_')
            out.add(
                when (primary) {
                    "hi", "mr", "ne", "sa" -> OcrScript.DEVANAGARI
                    "zh" -> OcrScript.CHINESE
                    "ja" -> OcrScript.JAPANESE
                    "ko" -> OcrScript.KOREAN
                    else -> OcrScript.LATIN
                },
            )
        }
        if (out.isEmpty()) out.add(OcrScript.LATIN)
        return out.toList()
    }

    private fun recognizerFor(script: OcrScript): TextRecognizer = when (script) {
        OcrScript.LATIN -> TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        OcrScript.DEVANAGARI ->
            TextRecognition.getClient(DevanagariTextRecognizerOptions.Builder().build())
        OcrScript.CHINESE ->
            TextRecognition.getClient(ChineseTextRecognizerOptions.Builder().build())
        OcrScript.JAPANESE ->
            TextRecognition.getClient(JapaneseTextRecognizerOptions.Builder().build())
        OcrScript.KOREAN ->
            TextRecognition.getClient(KoreanTextRecognizerOptions.Builder().build())
    }

    /** Decode with bounds-aware downsampling to at most 1600px (ML Kit sweet spot). */
    private fun decodeBounded(file: File): Bitmap? {
        if (!file.isFile) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        val options = BitmapFactory.Options().apply {
            inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight, 1600)
        }
        return BitmapFactory.decodeFile(file.absolutePath, options)
    }

    private fun normalized(value: Int?, total: Int): Double =
        if (value == null || total <= 0) 0.0 else (value.toDouble() / total).coerceIn(0.0, 1.0)

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    private class DocEntry(
        val documentId: String,
        val name: String,
        val mimeType: String,
        val lastModified: Long,
    ) {
        val isDirectory: Boolean
            get() = mimeType == DocumentsContract.Document.MIME_TYPE_DIR
    }

    private fun children(treeUri: Uri, parentDocumentId: String): List<DocEntry> {
        val childrenUri =
            DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocumentId)
        val out = ArrayList<DocEntry>()
        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
        )
        activity.contentResolver.query(childrenUri, projection, null, null, null)
            ?.use { cursor ->
                while (cursor.moveToNext()) {
                    val id = cursor.getString(0) ?: continue
                    val name = cursor.getString(1) ?: continue
                    val mime = cursor.getString(2) ?: ""
                    val modified = if (cursor.isNull(3)) 0L else cursor.getLong(3)
                    out.add(DocEntry(id, name, mime, modified))
                }
            }
        return out
    }

    private fun displayName(treeUri: Uri): String {
        val docUri = DocumentsContract.buildDocumentUriUsingTree(
            treeUri,
            DocumentsContract.getTreeDocumentId(treeUri),
        )
        try {
            activity.contentResolver.query(
                docUri,
                arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME),
                null,
                null,
                null,
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    cursor.getString(0)?.let { return it }
                }
            }
        } catch (_: Exception) {
            // Fall through to the URI segment.
        }
        return treeUri.lastPathSegment ?: "Imported folder"
    }

    private fun isSupportedImage(name: String, mimeType: String): Boolean {
        if (mimeType.startsWith("image/")) return true
        val ext = name.substringAfterLast('.', "").lowercase()
        return ext.isNotEmpty() && IMAGE_EXTENSIONS.split(',').contains(ext)
    }

    private fun sanitize(raw: String): String {
        val cleaned = raw.replace(Regex("[^A-Za-z0-9._ -]"), "_").trim().trim('.')
        return if (cleaned.isEmpty()) "Imported folder" else cleaned.take(60)
    }

    private fun joinRelative(relative: String, name: String): String =
        if (relative.isEmpty()) name else "$relative/$name"

    /**
     * Reuse the staging folder for the same tree, but never merge two different
     * trees that share a display name ("Camera" on internal storage and on an SD
     * card). A marker file records which tree owns each staging folder.
     */
    private fun uniqueDestRoot(root: File, baseName: String, treeUri: Uri): File {
        val uri = treeUri.toString()
        var index = 2
        var candidate = File(root, baseName)
        while (candidate.exists()) {
            val owner = try {
                val marker = File(candidate, TREE_MARKER)
                if (marker.isFile) marker.readText().trim() else ""
            } catch (_: Exception) {
                ""
            }
            // An unmarked folder comes from an older build; adopt it.
            if (owner.isEmpty() || owner == uri) break
            // Keep the whole name within sanitize()'s 60-char cap so a rescan
            // passes the stored folder back unchanged.
            candidate = File(root, "${baseName.take(55)}-$index")
            index += 1
        }
        if (!candidate.exists() && !candidate.mkdirs()) {
            throw IllegalStateException("Could not create the import folder")
        }
        try {
            File(candidate, TREE_MARKER).writeText(uri)
        } catch (_: Exception) {
            // The marker only prevents name collisions; the copy still works.
        }
        return candidate
    }

    /**
     * Copy one document. Tries a downscaled JPEG re-encode first and falls back
     * to a raw byte copy when the format cannot be decoded (HEIC on old
     * Android, TIFF, truncated downloads).
     *
     * @return bytes written, or 0 when the document could not be read.
     */
    private fun copyDocument(
        treeUri: Uri,
        entry: DocEntry,
        target: File,
        maxDimension: Int,
        quality: Int,
    ): Long {
        val docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, entry.documentId)

        if (maxDimension > 0 && isJpegEncodable(entry.name, entry.mimeType)) {
            val scaled = try {
                encodeScaled(docUri, target, maxDimension, quality)
            } catch (_: Exception) {
                -1L
            }
            if (scaled > 0L) return scaled
            target.delete()
        }

        return try {
            activity.contentResolver.openInputStream(docUri)?.use { input ->
                FileOutputStream(target).use { output ->
                    input.copyTo(output, 64 * 1024)
                }
            }
            if (target.exists()) target.length() else 0L
        } catch (_: Exception) {
            0L
        }
    }

    private fun isJpegEncodable(name: String, mimeType: String): Boolean {
        val ext = name.substringAfterLast('.', "").lowercase()
        if (ext in setOf("heic", "heif") || mimeType == "image/heic" || mimeType == "image/heif") {
            // BitmapFactory decodes HEIF from Android 9. Older devices fall back
            // to a raw copy that the Rust decoder reports as unsupported.
            return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
        }
        return mimeType == "image/jpeg" ||
            mimeType == "image/png" ||
            mimeType == "image/webp" ||
            ext in setOf("jpg", "jpeg", "png", "webp", "bmp")
    }

    private fun encodeScaled(
        docUri: Uri,
        target: File,
        maxDimension: Int,
        quality: Int,
    ): Long {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        openStream(docUri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return -1L

        val options = BitmapFactory.Options().apply {
            inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight, maxDimension)
        }
        val decoded = openStream(docUri)?.use { BitmapFactory.decodeStream(it, null, options) }
            ?: return -1L

        val longest = max(decoded.width, decoded.height)
        val bitmap: Bitmap = if (longest > maxDimension) {
            val ratio = maxDimension.toFloat() / longest.toFloat()
            Bitmap.createScaledBitmap(
                decoded,
                (decoded.width * ratio).toInt().coerceAtLeast(1),
                (decoded.height * ratio).toInt().coerceAtLeast(1),
                true,
            )
        } else {
            decoded
        }

        return try {
            FileOutputStream(target).use { out ->
                bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
            }
            target.length()
        } finally {
            if (bitmap !== decoded) bitmap.recycle()
            decoded.recycle()
        }
    }

    private fun openStream(uri: Uri): InputStream? =
        try {
            activity.contentResolver.openInputStream(uri)
        } catch (_: Exception) {
            null
        }

    private fun sampleSize(width: Int, height: Int, maxDimension: Int): Int {
        var sample = 1
        var longest = max(width, height)
        while (longest / 2 >= maxDimension) {
            longest /= 2
            sample *= 2
        }
        return sample
    }

    private fun availableBytes(): Long {
        return try {
            val stat = StatFs(activity.filesDir.absolutePath)
            stat.availableBytes
        } catch (_: Exception) {
            0L
        }
    }
}
