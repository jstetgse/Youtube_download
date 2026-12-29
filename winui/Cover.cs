using Windows.Graphics.Imaging;
using Windows.Storage.Streams;
namespace MediaDownloader;

public record Cover(byte[] Bytes, int Width, int Height, int X, int Y)
{
    private static bool HasBorders(byte[] pixels, int w, int h)
    {
        bool horizontal = w > h;
        int length = Math.Max(w,h), breadth = Math.Min(w,h);
        int edge = (length - breadth) / 2;
        if (edge < 5 || edge > length / 3 || breadth < 40) return false;
        foreach (bool reverse in new[] { false, true })
        {
            int matches = 0, busy = 0;
            for (int i = 0; i < 24; i++)
            {
                int cross = (i + 2) * (breadth - 1) / 27;
                int At(int x)
                {
                    int pos = reverse ? length - 1 - x : x;
                    return 4 * (horizontal ? cross * w + pos : pos * w + cross);
                }
                int Diff(int a, int b)
                {
                    var delta = 0;
                    for (int c = 0; c < 3; c++) delta = Math.Max(delta, Math.Abs(pixels[At(a)+c] - pixels[At(b)+c]));
                    return delta;
                }
                if (Diff(edge-2,edge+1) >= 19 && Diff(edge-1,edge) >= 11 && Diff(edge-2,edge-4) <= 9) matches++;
                for (int j = 2; j < edge-3; j++)
                    if (Diff(j-1,j) > 33) { busy++; break; }
            }
            if (matches < 17 || busy > 2) return false;
        }
        return true;
    }

    public static async Task<(uint Width,uint Height)> Dimensions(byte[] source)
    {
        if (source.Length > 8388608) throw new IOException("이미지 제한은 8 MB입니다.");
        using var input = new InMemoryRandomAccessStream();
        await input.AsStreamForWrite().WriteAsync(source);
        input.Seek(0);
        var decoder = await BitmapDecoder.CreateAsync(input);
        if ((long)decoder.PixelWidth*decoder.PixelHeight > 16000000) throw new IOException("이미지 크기는 1600만 픽셀까지 지원합니다.");
        return (decoder.PixelWidth,decoder.PixelHeight);
    }

    public static async Task<Cover> Render(byte[] source, int mode, double zoom, double x, double y)
    {
        if (source.Length > 8*1024*1024) throw new IOException("이미지 제한은 8 MB입니다.");
        using var input = new InMemoryRandomAccessStream();
        await input.AsStreamForWrite().WriteAsync(source);
        input.Seek(0);
        var decoder = await BitmapDecoder.CreateAsync(input);
        int w = (int)decoder.PixelWidth, h = (int)decoder.PixelHeight;
        if ((long)w*h > 16000000 || w <= 0 || h <= 0) throw new IOException("이미지 크기는 1600만 픽셀까지 지원합니다.");
        var format = BitmapPixelFormat.Bgra8;
        var alpha = BitmapAlphaMode.Ignore;
        var orientation = ExifOrientationMode.IgnoreExifOrientation;
        var colors = ColorManagementMode.DoNotColorManage;
        if (mode == 1 && w != h)
        {
            var pixels = await decoder.GetPixelDataAsync(format, alpha, new BitmapTransform(), orientation, colors);
            mode = HasBorders(pixels.DetachPixelData(), w, h) ? 2 : 0;
        }
        if ((mode == 0 || w == h && mode != 3) && source.Length <= 1048576 && source[0] == 255 && source[1] == 216)
            return new(source,w,h,0,0);
        int side = Math.Max(1,(int)Math.Round(Math.Min(w,h)/(mode == 3 ? zoom : 1)));
        int width = mode >= 2 ? side : w, height = mode >= 2 ? side : h;
        int left = (int)Math.Round((w-width)*(mode == 3 ? x : .5));
        int top = (int)Math.Round((h-height)*(mode == 3 ? y : .5));
        for (int pass = 0; pass < 3; pass++)
        {
            double ratio = pass < 2 ? 1 : Math.Min(1,1200d / Math.Max(width,height));
            uint scaledWidth = (uint)Math.Max(1, Math.Round(w*ratio)), scaledHeight = (uint)Math.Max(1,Math.Round(h*ratio));
            var bounds = new BitmapBounds { X=(uint)(left*ratio), Y=(uint)(top*ratio), Width=(uint)Math.Max(1,Math.Round(width*ratio)), Height=(uint)Math.Max(1,Math.Round(height*ratio)) };
            var transform = new BitmapTransform { Bounds=bounds, ScaledWidth=scaledWidth, ScaledHeight=scaledHeight };
            var data = await decoder.GetPixelDataAsync(format,alpha,transform,orientation,colors);
            using var output = new InMemoryRandomAccessStream();
            var options = new BitmapPropertySet { ["ImageQuality"] = new BitmapTypedValue(pass == 0 ? .94f : .9f, Windows.Foundation.PropertyType.Single) };
            var encoder = await BitmapEncoder.CreateAsync(BitmapEncoder.JpegEncoderId,output,options);
            encoder.SetPixelData(format,alpha,bounds.Width,bounds.Height,96,96,data.DetachPixelData());
            await encoder.FlushAsync();
            if (output.Size > 1048576) continue;
            output.Seek(0);
            var bytes = new byte[output.Size];
            await output.AsStreamForRead().ReadExactlyAsync(bytes);
            return new(bytes,(int)bounds.Width,(int)bounds.Height,left,top);
        }
        throw new IOException("커버를 1 MB 이내로 줄일 수 없습니다.");
    }
}
