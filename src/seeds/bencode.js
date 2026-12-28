'use strict';

const [DICTIONARY, LIST, INTEGER, END, COLON] = [...'dlie:'].map((char) => char.charCodeAt(0));

function decodeBencode(buffer) {
  let position = 0;

  function readUntil(mark) {
    const end = buffer.indexOf(mark, position);
    if (end < 0) throw new Error('resposta inválida do tracker');
    const text = buffer.toString('latin1', position, end);
    position = end + 1;
    return text;
  }

  function readBytes() {
    const length = Number(readUntil(COLON));
    if (!Number.isInteger(length) || length < 0 || position + length > buffer.length) {
      throw new Error('resposta inválida do tracker');
    }
    position += length;
    return buffer.subarray(position - length, position);
  }

  function readEntries(readEntry) {
    position++;
    while (buffer[position] !== END) readEntry();
    position++;
  }

  function readValue() {
    const kind = buffer[position];
    if (kind === INTEGER) {
      position++;
      return Number(readUntil(END));
    }
    if (kind === LIST) {
      const list = [];
      readEntries(() => list.push(readValue()));
      return list;
    }
    if (kind === DICTIONARY) {
      const dictionary = new Map();
      readEntries(() => dictionary.set(readBytes().toString('latin1'), readValue()));
      return dictionary;
    }
    return readBytes();
  }

  return readValue();
}

module.exports = { decodeBencode };
