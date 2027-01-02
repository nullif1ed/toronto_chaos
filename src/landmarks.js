// Facade materials and colours of well-known buildings, which the map data rarely records.
// style: 0 curtain wall, 1 brick, 2 masonry with punched windows, 3 plain, 5 ribbon windows.
export const LANDMARKS = [
  // Toronto
  [/^Toronto City Hall$|^(East|West) Tower$|^Council Chambers$/, { style: 5, color: 0xd9d4c8 }],
  [/^Old City Hall$/, { style: 2, color: 0xc29a74, roof: 0x4d5a52 }],
  [/Eaton Centre/, { style: 5, color: 0xd8d2c6 }],
  [/Royal Bank Plaza/, { style: 0, color: 0xd9bd80 }],
  [/Toronto.Dominion|^TD (Bank|North|West|South|Centre)|Ernst & Young Tower/, { style: 0, color: 0x3a3834 }],
  [/First Canadian Place/, { style: 5, color: 0xf4f3ee }],
  [/Scotia Plaza/, { style: 2, color: 0xa9604e }],
  [/Commerce Court/, { style: 0, color: 0xc9d2d6 }],
  [/Royal York/, { style: 2, color: 0xd2c3a0, roof: 0x5f8f7c }],
  [/^Union Station/, { style: 2, color: 0xf2e6cc, roof: 0x5f8f7c }],
  [/Osgoode Hall/, { style: 2, color: 0xe4d6bc }],
  [/St\.? Lawrence (Market|Hall)/, { style: 1, color: 0xd98a6a, roof: 0x55524e }],
  // Ottawa
  [/Centre Block|East Block|West Block|Peace Tower|Library of Parliament/, { style: 2, color: 0xb5a184, roof: 0x5f8f7c }],
  [/Château Laurier/, { style: 2, color: 0xcfc4a6, roof: 0x5f8f7c }],
  [/Supreme Court/, { style: 2, color: 0xbfb39a, roof: 0x5f8f7c }],
  // Montreal and Vancouver
  [/Place Ville.Marie/, { style: 0, color: 0xcfd6da }],
  [/1000.{0,6}Gauchetière/, { style: 2, color: 0xc4a095, roof: 0x5f8f7c }],
  [/Basilique Notre-Dame/, { style: 2, color: 0xaaa59a, roof: 0x5d6468 }],
  [/Marine Building/, { style: 2, color: 0xe2c498 }],
  [/Law Courts National Historic|Vancouver Art Gallery/, { style: 2, color: 0xe6e0d2, roof: 0x5f8f7c }],
  [/Waterfront Station/, { style: 1, color: 0xd9825f, roof: 0x55524e }],
  [/Marie-Reine-du-Monde/, { style: 2, color: 0xd0cabc, roof: 0x5f8f7c }],
  [/Banque de Montréal|Gare Windsor|Édifice Sun Life/, { style: 2, color: 0xd6cfbd }],
  [/Hotel Vancouver|Fairmont Hotel Vancouver/, { style: 2, color: 0xc2b294, roof: 0x5f8f7c }],
  // New York
  [/Stock Exchange/, { style: 2, color: 0xf6f2e8 }],
  [/Federal Hall|Tweed Courthouse|Municipal Building|Thurgood Marshall/, { style: 2, color: 0xece6d8 }],
  [/Woolworth/, { style: 2, color: 0xe6dcc4, roof: 0x5f8f7c }],
  [/Trinity Church/, { style: 2, color: 0x8a6a58, roof: 0x4a4a4e }],
  [/One World Trade/, { style: 0, color: 0xbfd8ea }],
  // Chicago
  [/Willis Tower/, { style: 0, color: 0x2e3032 }],
  [/Aon Center/, { style: 5, color: 0xf0eee8 }],
  [/Wrigley Building/, { style: 2, color: 0xf4f0e4 }],
  [/Tribune Tower/, { style: 2, color: 0xcabd9e }],
  [/Art Institute/, { style: 2, color: 0xe4d9bf, roof: 0x5f8f7c }],
  [/Chicago City Hall|Chicago Cultural Center|Union Station/, { style: 2, color: 0xe2dac6 }],
  [/Board of Trade/, { style: 2, color: 0xd8d2c4, roof: 0x5f8f7c }],
];
export const landmark = name => (name && LANDMARKS.find(([re]) => re.test(name))?.[1]) || null;
