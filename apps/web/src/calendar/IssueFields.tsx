import type { IssueField } from '../../../../packages/contracts/src';
import { useI18n } from '../i18n';

/** Inputs for the fields of a Redmine issue form. */
export function IssueFields({
  fields,
  valueOf,
  disabled,
  onChange,
}: {
  fields: IssueField[];
  valueOf(field: IssueField): string[];
  disabled: boolean;
  onChange(key: string, values: string[]): void;
}) {
  const { serverText } = useI18n();
  return (
    <div className="editor-fields">
      {fields.map((field, index) => {
        const values = valueOf(field);
        const props = {
          id: `issue-field-${index}`,
          disabled,
          required: field.required,
        };
        return (
          <div key={field.key}>
            <label htmlFor={props.id}>
              {serverText(field.label)}
              {field.required ? ' *' : ''}
            </label>
            {field.kind === 'select' ? (
              <select
                {...props}
                multiple={field.multiple}
                value={field.multiple ? values : (values[0] ?? '')}
                onChange={(event) =>
                  onChange(
                    field.key,
                    Array.from(event.target.selectedOptions, (o) => o.value),
                  )
                }
              >
                {field.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : field.kind === 'textarea' ? (
              <textarea
                {...props}
                rows={field.key === 'issue[description]' ? 6 : 3}
                value={values[0] ?? ''}
                onChange={(event) => onChange(field.key, [event.target.value])}
              />
            ) : (
              <input
                {...props}
                type={field.kind}
                step={field.kind === 'number' ? 'any' : undefined}
                value={values[0] ?? ''}
                onChange={(event) => onChange(field.key, [event.target.value])}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
