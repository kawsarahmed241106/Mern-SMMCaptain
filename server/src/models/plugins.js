// Shared schema options: expose `id` instead of `_id`/`__v` in API responses.
export const jsonOptions = {
  virtuals: true,
  versionKey: false,
  transform(_doc, ret) {
    ret.id = String(ret._id);
    delete ret._id;
    return ret;
  }
};

export const baseSchemaOptions = {
  timestamps: false,
  toJSON: jsonOptions,
  toObject: jsonOptions,
  minimize: false
};
