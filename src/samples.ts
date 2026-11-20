import type { Grade } from "./grounding.ts";

// Our own short texts in the style of a primary-school page (no copyrighted textbook pages).
export interface Sample {
  id: string;
  title: string;
  grade: Grade;
  text: string;
}

export const SAMPLES: Sample[] = [
  {
    id: "payiz",
    title: "Payız",
    grade: "1-2",
    text:
      "Payız gəldi. Ağacların yarpaqları saralır və yerə tökülür. Havalar sərinləşir, tez-tez yağış yağır. " +
      "Köçəri quşlar isti ölkələrə uçur. Bağlarda alma, armud və heyva yetişir. Uşaqlar sevinclə məktəbə gedir.",
  },
  {
    id: "su-dovrani",
    title: "Su dövranı",
    grade: "3-4",
    text:
      "Su dövranı təbiətdə suyun daim hərəkət etməsidir. Günəş dənizlərin və çayların suyunu qızdırır, su " +
      "buxarlanır və havaya qalxır. Yuxarıda buxar soyuyur, kondensasiya olunur və buludlar əmələ gəlir. " +
      "Buludlar ağırlaşanda yağış və ya qar yağır. Yağış suyu yenidən çaylara, göllərə və yeraltı sulara qayıdır.",
  },
  {
    id: "fotosintez",
    title: "Bitkilər necə qidalanır?",
    grade: "5-6",
    text:
      "Yaşıl bitkilər öz qidasını özləri hazırlayır. Bu proses fotosintez adlanır. Bitkinin yarpaqlarında " +
      "xlorofil adlı yaşıl maddə var. Xlorofil günəş işığını udur. Bitki kökləri ilə torpaqdan su, yarpaqlardakı " +
      "kiçik dəliklərlə isə havadan karbon qazı alır. Günəş işığının enerjisi ilə su və karbon qazından şəkər " +
      "əmələ gəlir. Bu zaman havaya oksigen buraxılır. Biz nəfəs alanda həmin oksigendən istifadə edirik.",
  },
];
