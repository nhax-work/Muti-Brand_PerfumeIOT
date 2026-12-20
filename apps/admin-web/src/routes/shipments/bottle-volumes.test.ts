import { describe, expect, it } from 'vitest';
import { parseVolumeList, resizeVolumes } from './bottle-volumes';

describe('bottle-volumes (ADR-0065 mục 8)', () => {
  it('resizeVolumes thêm ô trống hoặc bỏ ô cuối, giữ giá trị đã nhập', () => {
    expect(resizeVolumes([500, 470], 4)).toEqual([500, 470, null, null]);
    expect(resizeVolumes([500, 470, 250], 2)).toEqual([500, 470]);
    expect(resizeVolumes(undefined, 0)).toEqual([]);
  });

  it('parseVolumeList đọc số cách nhau bởi dấu phẩy, chấm phẩy, khoảng trắng hoặc xuống dòng', () => {
    expect(parseVolumeList('500, 470;250\n120.5  abc')).toEqual([500, 470, 250, 120.5]);
    expect(parseVolumeList('  ')).toEqual([]);
  });
});
