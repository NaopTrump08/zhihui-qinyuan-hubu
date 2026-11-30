import { formBindingData, FormExtensionAbility, formInfo, formProvider } from '@kit.FormKit';
import { Want } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';

export const WIDGET_PREF_NAME = 'hubu_widget_store';
export const WIDGET_PREF_KEY_PAYLOAD = 'payload_json';
export const WIDGET_PREF_KEY_FORM_IDS = 'active_form_ids';

export default class EntryFormAbility extends FormExtensionAbility {
  onAddForm(want: Want): formBindingData.FormBindingData {
    const formId = want.parameters?.[formInfo.FormParam.IDENTITY_KEY] as string | undefined;
    const pref = preferences.getPreferencesSync(this.context, { name: WIDGET_PREF_NAME });

    if (formId) {
      const rawIds = pref.getSync(WIDGET_PREF_KEY_FORM_IDS, '[]') as string;
      try {
        const list = JSON.parse(rawIds) as string[];
        if (!list.includes(formId)) {
          list.push(formId);
          pref.putSync(WIDGET_PREF_KEY_FORM_IDS, JSON.stringify(list));
          pref.flush();
        }
      } catch {
        pref.putSync(WIDGET_PREF_KEY_FORM_IDS, JSON.stringify([formId]));
        pref.flush();
      }
    }

    const payloadJson = pref.getSync(WIDGET_PREF_KEY_PAYLOAD, '{}') as string;
    return formBindingData.createFormBindingData({
      widgetJson: payloadJson,
    });
  }

  onUpdateForm(formId: string): void {
    const pref = preferences.getPreferencesSync(this.context, { name: WIDGET_PREF_NAME });
    const payloadJson = pref.getSync(WIDGET_PREF_KEY_PAYLOAD, '{}') as string;
    const data = formBindingData.createFormBindingData({
      widgetJson: payloadJson,
    });
    formProvider.updateForm(formId, data).catch(() => {});
  }

  onRemoveForm(formId: string): void {
    const pref = preferences.getPreferencesSync(this.context, { name: WIDGET_PREF_NAME });
    const rawIds = pref.getSync(WIDGET_PREF_KEY_FORM_IDS, '[]') as string;
    try {
      const list = (JSON.parse(rawIds) as string[]).filter((id) => id !== formId);
      pref.putSync(WIDGET_PREF_KEY_FORM_IDS, JSON.stringify(list));
      pref.flush();
    } catch {
      // ignore
    }
  }
}
