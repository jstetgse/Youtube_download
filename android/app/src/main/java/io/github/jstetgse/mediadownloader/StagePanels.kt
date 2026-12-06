package io.github.jstetgse.mediadownloader

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp

@Composable
internal fun BrandIcon(modifier: Modifier = Modifier) {
    Image(painterResource(R.drawable.brand_mark), null, modifier.size(32.dp))
}
