package io.github.jstetgse.mediadownloader

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase
import androidx.room.Update
import androidx.room.Upsert
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.Flow

internal object TaskState {
    const val WAITING = "waiting"
    const val RUNNING = "running"
    const val DONE = "done"
    const val FAILED = "failed"
    const val CANCELLED = "cancelled"
    const val INTERRUPTED = "interrupted"
}

internal enum class QueueMode { IDLE, PAUSED, ACTIVE, PAUSE_AFTER_CURRENT }

@Entity(indices = [Index("state"), Index("videoId", "format", "quality")])
internal data class DownloadTask(
    @PrimaryKey val id: String,
    val position: Long,
    val videoId: String,
    val url: String,
    val format: String,
    val quality: Int?,
    val title: String?,
    val state: String = TaskState.WAITING,
    val error: String? = null,
    val receiptUri: String? = null,
    val receiptBytes: Long? = null,
    val receiptSha256: String? = null,
    val localOptions: String? = null,
    val encoderLabel: String? = null,
) {
    val isLocal: Boolean get() = localOptions != null
}

@Entity
internal data class QueueStatus(@PrimaryKey val id: Int = 1, val mode: String)

@Dao
internal interface QueueDao {
    @Query("SELECT * FROM DownloadTask ORDER BY position, id")
    fun observeTasks(): Flow<List<DownloadTask>>

    @Query("SELECT * FROM QueueStatus WHERE id = 1")
    fun observeStatus(): Flow<QueueStatus?>

    @Query("SELECT * FROM QueueStatus WHERE id = 1")
    suspend fun status(): QueueStatus?

    @Upsert suspend fun putStatus(value: QueueStatus)
    @Insert suspend fun insert(task: DownloadTask)
    @Update suspend fun update(task: DownloadTask)

    @Query("SELECT * FROM DownloadTask WHERE id = :id")
    suspend fun task(id: String): DownloadTask?

    @Query("SELECT * FROM DownloadTask ORDER BY position, id")
    suspend fun tasks(): List<DownloadTask>

    @Query("SELECT * FROM DownloadTask WHERE state = 'waiting' ORDER BY position, id LIMIT 1")
    suspend fun next(): DownloadTask?

    @Query("SELECT COALESCE(MAX(position), 0) FROM DownloadTask")
    suspend fun lastPosition(): Long

    @Query("SELECT * FROM DownloadTask WHERE state = 'running' LIMIT 1")
    suspend fun active(): DownloadTask?

    @Query("SELECT * FROM DownloadTask WHERE videoId = :id AND format = :format AND quality IS :quality")
    suspend fun equivalents(id: String, format: String, quality: Int?): List<DownloadTask>

    @Query("UPDATE DownloadTask SET state = 'cancelled', error = NULL WHERE state IN ('waiting', 'interrupted') AND receiptUri IS NULL")
    suspend fun cancelWaiting()

    @Query("UPDATE DownloadTask SET state = 'waiting', error = NULL WHERE state = 'interrupted' AND receiptUri IS NULL")
    suspend fun resumeInterrupted()

    @Query("DELETE FROM DownloadTask WHERE id = :id")
    suspend fun delete(id: String)
}

@Database(entities = [DownloadTask::class, QueueStatus::class], version = 2, exportSchema = true)
internal abstract class QueueDatabase : RoomDatabase() {
    abstract fun queue(): QueueDao
}

internal val QUEUE_1_TO_2 = object : Migration(1, 2) {
    override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL("ALTER TABLE DownloadTask ADD COLUMN localOptions TEXT")
        db.execSQL("ALTER TABLE DownloadTask ADD COLUMN encoderLabel TEXT")
    }
}
