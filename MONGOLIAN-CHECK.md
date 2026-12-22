# Mongolian lines to check

Every line passed your Mongolian checker with no findings, but the checker cannot hear whether a sentence sounds natural. These are the ones I am unsure about. Change them in `src/i18n/mn.ts`.

## Wording

| Line on the site | Name in the file | Why I am unsure |
|---|---|---|
| Унаа зарлах / Унаагаа зарлах | `navOffer`, `offerTitle`, `post` | Meant as "post a ride". Could someone read it as advertising a car for sale? |
| 5 минут хоцорлоо | `lateMsg` | Meant as "I'm running 5 minutes late". Might sound like it already happened. Other option: 5 минут хоцрох нь |
| Танил хүнийхээ дулаан машинд суудалтай явна. | `heroText` | Meant to feel warm and certain. Is "суудалтай явна" natural here? |
| Энэ замын анхны гэрэл болоорой | `emptyCity` | A poetic line for an empty city. Beautiful or strange? |
| Таны гэрэл аслаа | `posted` | "Your light is on", shown after posting a ride |
| Буух цэг | `dropoff` | Where the rider gets off |
| Миний суух унаа / Миний жолоодох унаа | `asRider`, `asDriver` | Two headings on My rides |
| Хүн суулгана / Хамт сууна | `coWillDrive`, `coWillRide` | Very short, to fit a table |
| Гэртээ үлдсэн машин | `coCars` | "Cars left at home" |
| Дүүрсэн суудал | `coSeats` | "Seats filled" |
| Нууцаар мэдэгдэх | `report` | Meant as a private report, not a secret tip-off |
| Танд таалагдсан уу? | `howWas` | Would "Сайхан явсан уу?" be warmer? |
| Юу байвал та заавал оролцох вэ? | `suWhy` | "What would convince you?" |
| Загвар | `carModel` | Car model. Would people say "Марк"? |
| Жолоочоор унаагаа цуцлуулах | `demoDriverCancels` | Only in the demo settings |
| Бүх мэдээлэл зөвхөн таны төхөөрөмж дээр хадгалагдана. | `pr` | Your style guide prefers active verbs. Other option: Бүх мэдээллийг зөвхөн таны төхөөрөмж дээр хадгална. |
| Таны хариулт нийт дүнд нэмэгдлээ. | `suThanks` | Same point. Other option: Таны хариултыг нийт дүнд нэмлээ. |
| {name} энэ удаа суулгаж чадахгүй боллоо. | `nDeclined` | Real version: the driver said no. Is it polite enough? |
| Давтахаа болих | `endRide` | The driver stops a repeating ride for good |
| Ажлынхаа имэйлээр нэвтэрнэ үү. | `joinDomainBad` | Real version: a private email was used |
| Код өөр имэйл рүү авах | `joinEmailOther` | Real version: button to change the email |
| Ирээгүй бол спам хавтсаа харна уу. | `joinVerifyHint` | Real version: is "спам" the usual word? |

## Place names

These area names are my own groupings, not official names: **Баруун тал, Баруун төв, Хойд тал, Өмнөд тал, Зүүн тал, Төв**. Change them in `src/data/stops.json` if people say something else.

## Edges of the map

The outline follows built-up land. Please say if any of these should change:

- **Left outside:** Биокомбинат, Хужирбулан, Шадивлан, Яргайт
- **Kept inside:** Улиастай, Дамбадаржаа, Орбит, Нисэх
- **Left out as you asked:** Налайх and the new airport
