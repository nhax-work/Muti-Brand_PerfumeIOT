/** Container tối thiểu để kiểm parser; không phải clip có thể phát. */
export function bmffVideo(brand = 'isom', handler = 'vide') {
  const box = (name: string, body: Buffer) => {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(8 + body.length);
    header.write(name, 4);
    return Buffer.concat([header, body]);
  };
  return Buffer.concat([
    box('ftyp', Buffer.concat([Buffer.from(brand), Buffer.alloc(4), Buffer.from(brand)])),
    box(
      'moov',
      box('trak', box('mdia', box('hdlr', Buffer.concat([Buffer.alloc(8), Buffer.from(handler)])))),
    ),
    box('mdat', Buffer.from([0, 1, 2, 3])),
  ]);
}
