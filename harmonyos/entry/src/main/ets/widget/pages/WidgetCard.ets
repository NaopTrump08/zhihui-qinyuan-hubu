interface CardCourseItem {
  startTime: string;
  endTime: string;
  name: string;
  location: string;
  sectionText: string;
  statusTag: string;
  isFinished?: boolean;
  isOngoing?: boolean;
  accentHex?: string;
}

interface CardSpotlight {
  statusText: string;
  name: string;
  locationText: string;
}

interface CardPayload {
  datePillText?: string;
  statusPillText?: string;
  size?: string;
  gradColors?: string[];
  isLightText?: boolean;
  accentHex?: string;
  spotlight?: CardSpotlight | null;
  items?: CardCourseItem[];
}

const cardStorage = new LocalStorage();

@Entry(cardStorage)
@Component
struct WidgetCard {
  @LocalStorageProp('widgetJson') widgetJson: string = '{}';

  private parsePayload(): CardPayload {
    try {
      return JSON.parse(this.widgetJson) as CardPayload;
    } catch {
      return {};
    }
  }

  build() {
    const data = this.parsePayload();
    const isLightText = data.isLightText !== false;
    const grad = data.gradColors && data.gradColors.length >= 2
      ? data.gradColors
      : ['#090F1E', '#13223D', '#0C2D27'];
    const accent = data.accentHex || '#34D399';
    const textMain = isLightText ? '#F8FAFC' : '#0F172A';
    const textSub = isLightText ? '#CBD5E1' : '#475569';
    const items = (data.items || []).slice(0, 4);

    Column() {
      Row() {
        Row() {
          Circle({ width: 7, height: 7 })
            .fill(accent)
            .margin({ right: 6 })
          Text(data.datePillText || '智慧琴园 · 今日课表')
            .fontColor(textMain)
            .fontSize(12)
            .fontWeight(FontWeight.Bold)
        }
        .layoutWeight(1)

        Text(data.statusPillText || '待同步')
          .fontColor(textMain)
          .fontSize(10)
          .fontWeight(FontWeight.Bold)
          .padding({ left: 8, right: 8, top: 3, bottom: 3 })
          .borderRadius(12)
          .backgroundColor(isLightText ? '#28FFFFFF' : '#180F172A')
      }
      .width('100%')
      .margin({ bottom: 8 })

      if (data.size === 'compact' && data.spotlight) {
        Column() {
          Text(data.spotlight.statusText)
            .fontColor(accent)
            .fontSize(12)
            .fontWeight(FontWeight.Bold)
          Text(data.spotlight.name)
            .fontColor(textMain)
            .fontSize(17)
            .fontWeight(FontWeight.Bold)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .margin({ top: 4, bottom: 4 })
          Text(data.spotlight.locationText)
            .fontColor(textSub)
            .fontSize(11)
            .maxLines(1)
        }
        .alignItems(HorizontalAlign.Start)
        .justifyContent(FlexAlign.Center)
        .layoutWeight(1)
        .width('100%')
      } else if (items.length === 0) {
        Column() {
          Text('今日暂无排课 · 享受课余时光')
            .fontColor(textSub)
            .fontSize(12)
        }
        .justifyContent(FlexAlign.Center)
        .layoutWeight(1)
        .width('100%')
      } else {
        Column({ space: 5 }) {
          ForEach(items, (item: CardCourseItem, idx: number) => {
            Row() {
              Rect()
                .width(3.5)
                .height(22)
                .radius(2)
                .fill(item.accentHex || '#10B981')
                .margin({ right: 7 })

              Column() {
                Text(item.startTime)
                  .fontColor(textMain)
                  .fontSize(10.5)
                  .fontWeight(FontWeight.Bold)
                Text(item.endTime)
                  .fontColor(textSub)
                  .fontSize(9)
              }
              .width(38)
              .alignItems(HorizontalAlign.Start)

              Column() {
                Text(item.name)
                  .fontColor(textMain)
                  .fontSize(12)
                  .fontWeight(FontWeight.Bold)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                Text(`${item.location} · ${item.sectionText}`)
                  .fontColor(textSub)
                  .fontSize(9.5)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
              .layoutWeight(1)
              .alignItems(HorizontalAlign.Start)
              .margin({ left: 4, right: 6 })

              Text(item.statusTag)
                .fontColor(item.isOngoing ? accent : textMain)
                .fontSize(9.5)
                .fontWeight(FontWeight.Bold)
                .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                .borderRadius(8)
                .backgroundColor(item.isOngoing ? '#2810B981' : (isLightText ? '#24FFFFFF' : '#140F172A'))
            }
            .width('100%')
            .padding({ left: 8, right: 8, top: 6, bottom: 6 })
            .borderRadius(10)
            .backgroundColor(isLightText ? '#22FFFFFF' : '#B8FFFFFF')
            .opacity(item.isFinished ? 0.58 : 1)
          }, (item: CardCourseItem, idx: number) => `${idx}-${item.name}`)
        }
        .layoutWeight(1)
        .width('100%')
      }
    }
    .width('100%')
    .height('100%')
    .padding(12)
    .linearGradient({
      angle: 135,
      colors: [[grad[0], 0.0], [grad[1], 0.55], [grad[2] || grad[1], 1.0]],
    })
    .onClick(() => {
      postCardAction(this, {
        action: 'router',
        abilityName: 'EntryAbility',
      });
    })
  }
}
