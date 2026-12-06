package io.github.jstetgse.mediadownloader

import android.net.Uri
import androidx.room.Room
import androidx.sqlite.db.SupportSQLiteDatabase
import androidx.sqlite.db.SupportSQLiteOpenHelper
import androidx.sqlite.db.framework.FrameworkSQLiteOpenHelperFactory
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class ConversionMigrationTest {
    @Test fun migratesVersionOneAndQueuesLocalAfterExistingDownload() = migrate(1)
    @Test fun migratesVersionTwoAndPreservesConversionReceipt() = migrate(2)
    @Test fun migratesVersionThreeAndPreservesMusicReview() = migrate(3)

    private fun migrate(version: Int): Unit = runBlocking {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val legacy = instrumentation.context.assets.open("io.github.jstetgse.mediadownloader.QueueDatabase/" + version + ".json")
            .bufferedReader().use { JSONObject(it.readText()).getJSONObject("database") }
        val name = "migration-stage3-" + UUID.randomUUID() + ".db"
        val doneId = UUID.randomUUID().toString()
        val waitingId = UUID.randomUUID().toString()
        val oldOpenHelper = FrameworkSQLiteOpenHelperFactory().create(
            SupportSQLiteOpenHelper.Configuration.builder(context).name(name).callback(
                object : SupportSQLiteOpenHelper.Callback(version) {
                    override fun onCreate(db: SupportSQLiteDatabase) {
                        val entities = legacy.getJSONArray("entities")
                        for (i in 0 until entities.length()) {
                            val table = entities.getJSONObject(i)
                            val tableName = table.getString("tableName")
                            db.execSQL(table.getString("createSql").replace("\${TABLE_NAME}", tableName))
                            val indexes = table.optJSONArray("indices")
                            if (indexes != null) for (n in 0 until indexes.length()) {
                                db.execSQL(indexes.getJSONObject(n).getString("createSql").replace("\${TABLE_NAME}", tableName))
                            }
                        }
                        val setup = legacy.getJSONArray("setupQueries")
                        for (i in 0 until setup.length()) db.execSQL(setup.getString(i))
                    }

                    override fun onUpgrade(db: SupportSQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit
                },
            ).build(),
        )
        try {
            oldOpenHelper.use { helper ->
                val db = helper.writableDatabase
                db.execSQL("INSERT INTO QueueStatus (id,mode) VALUES (1,'PAUSED')")
                db.execSQL("INSERT INTO DownloadTask (id,position,videoId,url,format,state,receiptUri,receiptBytes,receiptSha256) " +
                    "VALUES (?,1,'HOfdboHvshg','https://youtu.be/HOfdboHvshg','MP4','done','content://media/19',12,'old-hash')",
                    arrayOf(doneId))
                db.execSQL("INSERT INTO DownloadTask (id,position,videoId,url,format,state) " +
                    "VALUES (?,2,'NPdgPZ0u3zQ','https://youtu.be/NPdgPZ0u3zQ','MP3','waiting')", arrayOf(waitingId))
                if (version >= 2) db.execSQL("UPDATE DownloadTask SET localOptions = 'original', encoderLabel = '스트림 복사' WHERE id = ?", arrayOf(doneId))
                if (version == 3) db.execSQL("INSERT INTO MusicReview VALUES ('legacy-review','https://youtu.be/NPdgPZ0u3zQ',1,'검토',NULL,0)")
            }
            val db = Room.databaseBuilder(context, QueueDatabase::class.java, name).addMigrations(QUEUE_1_TO_2, QUEUE_2_TO_3, QUEUE_3_TO_4).build()
            try {
                val queue = DownloadQueue(context, db)
                val old = queue.tasks.first()
                assertEquals(listOf(doneId, waitingId), old.map { it.id })
                assertEquals("old-hash", old.first().receiptSha256)
                assertEquals(if (version >= 2) "original" else null, old.first().localOptions)
                assertNull(old.first().music)
                assertNull(old.first().folderUri)
                assertEquals(0L, old.first().startedAt)
                if (version == 3) assertEquals("검토", queue.reviewRows().single().title)
                assertEquals(QueueMode.PAUSED.name, queue.status.first()?.mode)
                val track = MediaTrack(0, "h264", 320, 180, 1.0, 24.0, 400000, 0.0, 2.0, 0,
                    "yuv420p", 8, "", "", "", "tv")
                val input = LocalSelection(Uri.parse("content://test-provider/media/test"), "sample.mp4",
                    LocalInfo(2.0, track, null, HdrDetails()))
                assertEquals(1, queue.registerLocal(input, OutputFormat.MP4, LocalOptions()).added)
                assertEquals(0, queue.registerLocal(input, OutputFormat.MP4, LocalOptions()).added)
                queue.activate(recoverInterrupted = true)
                assertEquals(waitingId, queue.claim()?.id)
                queue.finish(waitingId, TaskState.DONE)
                assertTrue(queue.claim()?.isLocal == true)
            } finally {
                db.close()
            }
        } finally {
            context.deleteDatabase(name)
        }
    }
}
